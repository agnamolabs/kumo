/** CLI + tool executor. Every command id is a stable agent/MCP tool id. */

import { AGENT_TOOL_IDS, createToolRegistry, type ToolExecutor } from "../agent/tools.ts";
import { connectCdpUrl, DEFAULT_CDP_ENDPOINT, probeBrowser } from "../core/browser.ts";
import { PageSession } from "../core/page.ts";
import { createFixtureFetch } from "../core/fixture.ts";
import { doctorExitCode, formatDoctor, runDoctor } from "../core/doctor.ts";
import { stableStringify } from "../core/json.ts";
import { writeDataset } from "../core/output.ts";
import type { ClockLike, FetchLike, HttpResponseLike, JsonObject, JsonValue } from "../core/types.ts";
import { createGhostProfile, createHumanizeProfile, createPlainProfile, VirtualClock } from "../human/index.ts";
import { createMcpServer, lineStream } from "../mcp/server.ts";
import { extractPageRecord } from "../extract/index.ts";
import { runCrawl } from "../crawl/index.ts";
import { createFrameManifest, serializeManifest, replay, renderFrame } from "../record/index.ts";
import {
  VIDEO_DEFAULTS,
  VIDEO_NOTE,
  FIND_TEXT_TARGET,
  TYPED_TEXT,
  buildVideoManifest,
  checkNavigation,
  finishCapture,
  parseTextTarget,
  refuseVideoWithoutLive,
  resolveOnPath,
  resolveVideoSettings,
  runProcess,
  staleVideoFiles,
  videoFrameName,
  videoFramePattern,
  visibleChangePlan,
  type VideoSettings,
} from "../record/video.ts";
import { parseCliArgs, type CliCommand } from "./parse.ts";

export const FIXTURE_NOW = "2020-01-01T00:00:00.000Z";

export interface CliIo {
  out(text: string): void;
  err(text: string): void;
}

interface CommandResult {
  output: JsonValue;
  exitCode: number;
  text?: string;
}

class VirtualFixedClock implements ClockLike {
  time = 0;
  now(): number { return this.time; }
  async sleep(ms: number): Promise<void> { this.time += ms; }
}

function resolveFetch(fixture?: string): FetchLike {
  if (fixture) return createFixtureFetch(fixture);
  return (url, init) => globalThis.fetch(url, init) as Promise<HttpResponseLike>;
}

function resolveNow(fixture?: string): string {
  return fixture ? FIXTURE_NOW : new Date().toISOString();
}

async function readJson(path: string): Promise<JsonObject> {
  return JSON.parse(await Bun.file(path).text()) as JsonObject;
}

async function requireHtml(fetch: FetchLike, url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`fetch ${url} returned HTTP ${response.status}`);
  return response.text();
}

/** Injected so tests can run doctor without a real ffmpeg or the machine's PATH. */
export interface DoctorDeps {
  ffmpegProbe?: (command: string) => Promise<string>;
  searchPath?: () => string | undefined;
}

async function runDoctorCommand(input: { fixture?: string; cdp?: string; ffmpeg?: string }, deps: DoctorDeps = {}): Promise<CommandResult> {
  const lines = await runDoctor({ fixtureDir: input.fixture, cdpEndpoint: input.cdp, ffmpegPath: input.ffmpeg, ...deps });
  return {
    output: lines as unknown as JsonValue,
    exitCode: doctorExitCode(lines),
    text: `${formatDoctor(lines)}\n`,
  };
}

async function runScrapeCommand(input: { url: string; fixture?: string; schema?: string; out?: string }): Promise<CommandResult> {
  const now = resolveNow(input.fixture);
  const html = await requireHtml(resolveFetch(input.fixture), input.url);
  const schema = input.schema ? await readJson(input.schema) : undefined;
  const { record, extraction, schemaErrors } = extractPageRecord({ url: input.url, html, now, schema });
  const paths = await writeDataset({
    outDir: input.out ?? ".",
    records: [record],
    now,
    taskId: "kumo:scrape",
    input: { startUrls: [input.url] },
    extractors: extraction.provenance,
    perSource: { [extraction.source]: 1 },
  });
  return {
    output: { records: [record], errors: [], schemaErrors, source: extraction.source, provenance: extraction.provenance, outputs: paths } as unknown as JsonValue,
    exitCode: 0,
  };
}

async function runCrawlCommand(input: { url: string; fixture?: string; depth?: number; delay?: number; out?: string }): Promise<CommandResult> {
  const now = resolveNow(input.fixture);
  const result = await runCrawl({
    startUrls: [input.url],
    fetch: resolveFetch(input.fixture),
    clock: new VirtualFixedClock(),
    now,
    depth: input.depth ?? 2,
    delayMs: input.delay ?? 0,
    extract: ({ url, html, now: extractedAt }) => {
      const { record, extraction } = extractPageRecord({ url, html, now: extractedAt });
      return { record, provenance: extraction.provenance };
    },
  });
  const paths = await writeDataset({
    outDir: input.out ?? ".",
    records: result.records,
    errors: result.errors,
    now,
    taskId: "kumo:crawl",
    input: { startUrls: [input.url], depth: input.depth ?? 2, delay: input.delay ?? 0 },
  });
  return { output: { ...result, outputs: paths } as unknown as JsonValue, exitCode: 0 };
}

function buildTrace(input: { profile: "ghost" | "humanize" | "plain"; seed?: string }) {
  const clock = new VirtualClock();
  const seed = input.seed ?? "kumo-fixture-seed";
  const profile = input.profile === "ghost"
    ? createGhostProfile({ seed, clock })
    : input.profile === "humanize"
      ? createHumanizeProfile({ seed, clock })
      : createPlainProfile({ clock });
  profile.move({ x: 40, y: 40 }, { x: 740, y: 420 });
  profile.click({ x: 740, y: 420, width: 120, height: 40 });
  profile.scroll({ x: 740, y: 420 }, { x: 0, y: -180 });
  profile.type("hello world");
  return { profile, seed };
}

async function runInteractCommand(input: { url: string; profile: "ghost" | "humanize" | "plain"; seed?: string }): Promise<CommandResult> {
  const { profile, seed } = buildTrace(input);
  const trace = profile.trace();
  return {
    output: { command: "interact", url: input.url, profile: profile.name, seed, trace: trace.toJson(), hash: trace.hash() },
    exitCode: 0,
  };
}

/** Rejects after `ms` so a wedged target can never hang a capture run. */
function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_resolve, reject) => {
      setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    }),
  ]);
}

/**
 * Real, opt-in pixel capture against a running Chromium over CDP. Creates a
 * throwaway page target, navigates it, and writes real PNG frames via
 * `Page.captureScreenshot`. Returns null when no browser is reachable so the
 * caller keeps its deterministic (fixture) behavior. Never touches the network
 * beyond the local CDP endpoint.
 */
async function tryLiveCapture(input: {
  url: string;
  mode: "frames" | "screencast";
  outDir: string;
  cdp?: string;
}): Promise<null | { status: "captured"; count: number; frames: string[]; manifestPath: string; note: string }> {
  const endpoint = input.cdp ?? DEFAULT_CDP_ENDPOINT;
  const probe = await probeBrowser(endpoint);
  if (!probe.available) return null;

  const base = endpoint.replace(/\/$/, "");
  // Chrome requires PUT /json/new; fall back to GET for older builds.
  let target = await fetch(`${base}/json/new?about:blank`, { method: "PUT" });
  if (!target.ok) target = await fetch(`${base}/json/new?about:blank`);
  if (!target.ok) throw new Error(`could not open a page target (HTTP ${target.status})`);
  const created = (await target.json()) as { id: string; webSocketDebuggerUrl: string };

  const client = await withTimeout(connectCdpUrl(created.webSocketDebuggerUrl), 8000, "connect page target");
  try {
    const page = new PageSession(client);
    await withTimeout(client.send("Page.enable"), 5000, "Page.enable");
    const loaded = page.waitForLoad(6000);
    await withTimeout(page.navigate(input.url), 8000, "navigate");
    await loaded;
    await new Promise((resolve) => setTimeout(resolve, 400));

    const dir = `${input.outDir.replace(/[\\/]+$/, "")}/storage/record`;
    const count = input.mode === "screencast" ? 8 : 1;
    const frames: string[] = [];
    for (let index = 0; index < count; index += 1) {
      const data = await withTimeout(page.captureScreenshot("png"), 10000, "captureScreenshot");
      if (!data) throw new Error("Page.captureScreenshot returned no data");
      const name = `live-${String(index).padStart(3, "0")}.png`;
      // Zero-dep base64 -> bytes (no Buffer; Kumo publishes with no node types).
      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
      await Bun.write(`${dir}/${name}`, bytes);
      frames.push(`storage/record/${name}`);
      if (index < count - 1) await new Promise((resolve) => setTimeout(resolve, 120));
    }

    const note = "real PNG pixels captured via CDP Page.captureScreenshot (non-deterministic)";
    const manifest = { schemaVersion: 1, mode: input.mode, deterministic: false, status: "captured", target: input.url, count, frames, note };
    const manifestPath = "storage/record/live-manifest.json";
    await Bun.write(`${input.outDir.replace(/[\\/]+$/, "")}/${manifestPath}`, `${JSON.stringify(manifest, null, 2)}\n`);
    return { status: "captured", count, frames, manifestPath, note };
  } finally {
    await client.detach().catch(() => {});
    await fetch(`${base}/json/close/${created.id}`).catch(() => {});
  }
}

/**
 * Captures every page target the browser already has open — `kumo record * --live`.
 * Screenshots each open tab in place (no navigation, nothing is closed), so the
 * user's session is untouched. Returns null when no browser is reachable.
 */
async function captureOpenTargets(input: {
  mode: "frames" | "screencast";
  outDir: string;
  cdp?: string;
}): Promise<null | { status: "captured"; count: number; frames: string[]; manifestPath: string; note: string }> {
  const endpoint = input.cdp ?? DEFAULT_CDP_ENDPOINT;
  const probe = await probeBrowser(endpoint);
  if (!probe.available) return null;

  const base = endpoint.replace(/\/$/, "");
  const targets = (await (await fetch(`${base}/json`)).json()) as Array<{
    id: string; type: string; url: string; title: string; webSocketDebuggerUrl?: string;
  }>;
  const pages = targets.filter((t) => t.type === "page" && t.webSocketDebuggerUrl);
  if (!pages.length) throw new Error("no open page targets to capture");

  const dir = `${input.outDir.replace(/[\\/]+$/, "")}/storage/record`;
  const burst = input.mode === "screencast" ? 4 : 1;
  const frames: string[] = [];
  const shots: JsonValue[] = [];
  const errors: string[] = [];

  for (const target of pages) {
    let client: Awaited<ReturnType<typeof connectCdpUrl>> | null = null;
    try {
      client = await withTimeout(connectCdpUrl(target.webSocketDebuggerUrl!), 8000, `connect ${target.id}`);
      await withTimeout(client.send("Page.enable"), 5000, "Page.enable");
      const page = new PageSession(client);
      const slug = ((target.url || target.title || "target")
        .replace(/^https?:\/\//, "")
        .replace(/[^a-z0-9]+/gi, "-")
        .slice(0, 24)
        .replace(/-+$/, "")) || "target";
      const shotNames: string[] = [];
      for (let frame = 0; frame < burst; frame += 1) {
        // Bounded per shot: a wedged tab is skipped and reported, never hangs the run.
        const data = await withTimeout(page.captureScreenshot("png"), 10000, `screenshot ${slug}/${frame}`);
        if (!data) continue;
        const name = `live-${slug}${burst > 1 ? `-${frame}` : ""}.png`;
        await Bun.write(`${dir}/${name}`, Uint8Array.from(atob(data), (char) => char.charCodeAt(0)));
        shotNames.push(`storage/record/${name}`);
      }
      if (shotNames.length) {
        frames.push(...shotNames);
        shots.push({ id: target.id, url: target.url, title: target.title, frames: shotNames });
      }
    } catch (error) {
      errors.push(`${target.url || target.id}: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      await client?.detach().catch(() => {});
    }
  }

  if (!frames.length) throw new Error(errors[0] ?? "no open target produced a frame");
  const note = "captured every open page target in place via CDP Page.captureScreenshot (non-deterministic)";
  const manifest = { schemaVersion: 1, mode: input.mode, deterministic: false, status: "captured", targets: shots, count: frames.length, frames, errors, note };
  const manifestPath = "storage/record/live-manifest.json";
  await Bun.write(`${input.outDir.replace(/[\\/]+$/, "")}/${manifestPath}`, `${JSON.stringify(manifest, null, 2)}\n`);
  return { status: "captured", count: frames.length, frames, manifestPath, note };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Real video capture, `kumo record <url> --live --video`. Frames are real page
 * pixels taken through CDP `Page.captureScreenshot` at a fixed viewport, paced
 * to the requested frame rate; part-way through, CDP input events (a click and
 * typed text, or a scroll on a page with no text control) change what the page
 * shows. The external ffmpeg encodes the frames and ffprobe must confirm what
 * was written. Nothing here is deterministic and there is no fallback: no
 * browser, a failed navigation, an unchanged page, no ffmpeg or a disagreeing
 * ffprobe all fail instead of producing a video.
 */
async function captureVideo(input: { url: string; outDir: string; cdp?: string; settings: VideoSettings; ffmpeg?: string }) {
  const endpoint = input.cdp ?? DEFAULT_CDP_ENDPOINT;
  const probe = await probeBrowser(endpoint);
  if (!probe.available) {
    throw new Error(`no browser reachable at ${endpoint} (${probe.detail}); a video is a capture of a real page, so kumo record --video does not fall back`);
  }

  const base = endpoint.replace(/\/$/, "");
  // Chrome requires PUT /json/new; fall back to GET for older builds.
  let target = await fetch(`${base}/json/new?about:blank`, { method: "PUT" });
  if (!target.ok) target = await fetch(`${base}/json/new?about:blank`);
  if (!target.ok) throw new Error(`could not open a page target (HTTP ${target.status})`);
  const created = (await target.json()) as { id: string; webSocketDebuggerUrl: string };

  const outRoot = input.outDir.replace(/[\\/]+$/, "");
  const dir = `${outRoot}/storage/record`;
  const videoPath = "storage/record/session.mp4";

  const client = await withTimeout(connectCdpUrl(created.webSocketDebuggerUrl), 8000, "connect page target");
  try {
    const page = new PageSession(client);
    await withTimeout(client.send("Page.enable"), 5000, "Page.enable");
    // An even, fixed viewport: libx264 with yuv420p refuses odd dimensions.
    await client.send("Emulation.setDeviceMetricsOverride", {
      width: VIDEO_DEFAULTS.width,
      height: VIDEO_DEFAULTS.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const loaded = page.waitForLoad(6000);
    // Sent on the client rather than through PageSession.navigate because the
    // CDP answer carries `errorText` when navigation fails.
    const navigation = await withTimeout(client.send("Page.navigate", { url: input.url }), 8000, "navigate");
    checkNavigation(navigation, input.url);
    await loaded;
    await sleep(400);

    // The encoder reads every frame-NNNN.png in this folder, so frames and the
    // previous video of an earlier run are removed before anything is captured.
    const remove = async (path: string) => {
      const file = Bun.file(path) as unknown as { exists(): Promise<boolean>; delete(): Promise<void> };
      if (await file.exists()) await file.delete();
    };
    for (let stale = 0; stale < 10000; stale += 1) {
      if (!(await Bun.file(`${dir}/${videoFrameName(stale)}`).exists())) break;
      await remove(`${dir}/${videoFrameName(stale)}`);
    }
    // A failed re-run must not leave an older manifest beside a new unverified video.
    for (const stale of staleVideoFiles(outRoot)) await remove(stale);

    const { fps, durationMs } = input.settings;
    const interval = 1000 / fps;
    const minimumFrames = Math.ceil((durationMs / 1000) * fps);
    const changeAfter = Math.floor(minimumFrames * 0.4);
    const framePattern = `${dir}/${videoFramePattern()}`;
    const started = Date.now();
    let index = 0;
    let first: Uint8Array | null = null;
    let last = new Uint8Array(0);
    while (true) {
      const data = await withTimeout(page.captureScreenshot("png"), 10000, `captureScreenshot ${index}`);
      if (!data) throw new Error(`Page.captureScreenshot returned no data for frame ${index}`);
      // Zero-dep base64 -> bytes (no Buffer; Kumo publishes with no node types).
      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
      await Bun.write(`${dir}/${videoFrameName(index)}`, bytes);
      if (index === 0) first = bytes;
      last = bytes;
      index += 1;

      if (Date.now() - started >= durationMs && index >= minimumFrames) break;
      if (index > minimumFrames * 4) {
        throw new Error(`capture is falling behind: ${index} frames in ${Date.now() - started}ms cannot hold ${fps} fps`);
      }
      if (index === changeAfter) {
        const plan = visibleChangePlan(parseTextTarget(await withTimeout(page.evaluate(FIND_TEXT_TARGET), 5000, "find text control")), {
          width: VIDEO_DEFAULTS.width,
          height: VIDEO_DEFAULTS.height,
        });
        for (const step of plan) await client.send(step.method, step.params);
        await sleep(200);
      }
      const wait = started + index * interval - Date.now();
      if (wait > 0) await sleep(wait);
    }
    const captureMs = Date.now() - started;

    if (!first) throw new Error("no frame was captured");

    // Every refusal after the frames are on disk lives in finishCapture, which
    // the unit tests drive with an injected program lookup and process runner.
    const finished = await finishCapture(
      { framePattern, out: `${dir}/session.mp4`, fps, frameCount: index, first, last, ffmpeg: input.ffmpeg },
      {
        resolve: (command, explicit, folder) =>
          resolveOnPath(command, explicit, (path) => Bun.file(path).exists(), () => (folder ? `${folder};${process.env.PATH ?? ""}` : process.env.PATH)),
        run: runProcess,
        readFile: async (path) => new Uint8Array(await Bun.file(path).arrayBuffer()),
      },
    );
    const { width, height, firstLastFrameDiffer, sha256 } = finished;
    const capture = { source: "Page.captureScreenshot" as const, framePattern, fps, width, height, frameCount: index, captureMs, firstLastFrameDiffer };
    const manifest = buildVideoManifest({
      target: input.url,
      videoPath,
      framePattern,
      fps,
      width,
      height,
      frameCount: index,
      captureMs,
      firstLastFrameDiffer,
      sha256,
      ffprobe: finished.report,
      ffmpegArgs: finished.ffmpegArgs,
    });
    const manifestPath = "storage/record/video-manifest.json";
    await Bun.write(`${outRoot}/${manifestPath}`, `${JSON.stringify(manifest, null, 2)}\n`);
    return {
      videoRequested: true,
      deterministic: false as const,
      status: manifest.status,
      note: VIDEO_NOTE,
      target: input.url,
      manifestPath,
      video: { ...manifest.video, bytes: finished.check.sizeBytes },
      capture,
      ffprobe: finished.report,
      ffmpeg: { command: finished.ffmpeg, args: finished.ffmpegArgs },
      ffprobeCommand: { command: finished.ffprobe, args: finished.ffprobeArgs },
    };
  } finally {
    await client.detach().catch(() => {});
    await fetch(`${base}/json/close/${created.id}`).catch(() => {});
  }
}

async function runRecordCommand(input: { url?: string; mode: "frames" | "screencast"; out?: string; live?: boolean; all?: boolean; cdp?: string; video?: boolean; videoSettings?: VideoSettings; ffmpeg?: string }): Promise<CommandResult> {
  const outDir = input.out ?? ".";

  // A video is only ever a live capture. The parser refuses --video without
  // --live, and a missing browser fails here instead of falling back.
  if (input.video) {
    const captured = await captureVideo({ url: input.url!, outDir, cdp: input.cdp, settings: input.videoSettings!, ffmpeg: input.ffmpeg });
    return {
      output: { command: "record", mode: "screencast", live: true, all: false, ...captured } as unknown as JsonValue,
      exitCode: 0,
    };
  }

  // Opt-in real capture: only when --live is set and a browser answers on CDP.
  // The deterministic default below is unchanged, so fixture tests stay byte-identical.
  if (input.live) {
    const live = input.all
      ? await captureOpenTargets({ mode: input.mode, outDir, cdp: input.cdp })
      : await tryLiveCapture({ url: input.url!, mode: input.mode, outDir, cdp: input.cdp });
    if (live) {
      return {
        output: { command: "record", mode: input.mode, live: true, all: !!input.all, ...live } as unknown as JsonValue,
        exitCode: 0,
      };
    }
  }

  const { profile } = buildTrace({ profile: "ghost", seed: "record-seed" });
  const events = profile.trace().events();
  const frames = events.slice(0, 12).map((event, index) => ({
    index,
    elements: [
      { id: "url", kind: "text" as const, x: 16, y: 16, value: input.url ?? "" },
      { id: "event", kind: "text" as const, x: 16, y: 36 + index * 12, value: `${event.type}:${index}` },
    ],
  }));
  const manifest = createFrameManifest({
    composition: { id: "kumo-session", fps: 30, width: 800, height: 450, durationInFrames: frames.length },
    frames,
    props: { url: input.url ?? "", mode: "frames" },
  });
  const manifestPath = "storage/record/frame-manifest.json";
  await Bun.write(`${outDir.replace(/[\\/]+$/, "")}/${manifestPath}`, `${serializeManifest(manifest)}\n`);
  const firstFrame = renderFrame(manifest, 0);
  await Bun.write(`${outDir.replace(/[\\/]+$/, "")}/storage/record/frame-000.svg`, firstFrame.svg);

  if (input.mode === "frames") {
    return {
      output: { command: "record", mode: "frames", manifestPath, hash: manifest.id, frameCount: frames.length, composition: manifest.composition },
      exitCode: 0,
    };
  }

  // Native capture requires a browser and user consent (--live). The descriptor is
  // always explicit about being non-deterministic and never silently becomes frame mode.
  const descriptor = {
    schemaVersion: 1,
    mode: "screencast",
    deterministic: false,
    status: "awaiting-capture",
    mimeCandidates: ["video/webm;codecs=vp9", "video/webm", "video/mp4"],
    note: "pass --live with a browser on the CDP endpoint to capture real frames; no live capture in fixture mode",
    target: input.url ?? "",
  };
  const screencastPath = "storage/record/screencast.manifest.json";
  await Bun.write(`${outDir.replace(/[\\/]+$/, "")}/${screencastPath}`, `${JSON.stringify(descriptor)}\n`);
  return { output: { ...descriptor, command: "record", mode: "screencast", manifestPath: screencastPath }, exitCode: 0 };
}

async function runReplayCommand(input: { manifest: string }): Promise<CommandResult> {
  const data = await readJson(input.manifest);
  if (Array.isArray(data.frames)) {
    const result = replay(data as unknown as Parameters<typeof replay>[0]);
    return {
      output: { command: "replay", mode: "frames", composition: result.composition, frames: result.trace, count: result.frames.length },
      exitCode: 0,
    };
  }
  if (data.mode === "screencast") {
    return { output: { command: "replay", mode: "screencast", deterministic: false, status: data.status ?? "unknown", note: data.note ?? "" }, exitCode: 0 };
  }
  throw new Error(`${input.manifest} is neither a frame manifest nor a screencast descriptor`);
}

export async function dispatch(command: CliCommand, deps: DoctorDeps = {}): Promise<CommandResult> {
  switch (command.command) {
    case "doctor":
      return runDoctorCommand({ fixture: command.fixture, cdp: command.cdp, ffmpeg: command.ffmpeg }, deps);
    case "scrape":
      return runScrapeCommand({ url: command.url, fixture: command.fixture, schema: command.schema, out: command.out });
    case "crawl":
      return runCrawlCommand({ url: command.url, fixture: command.fixture, depth: command.depth, delay: command.delay, out: command.out });
    case "interact":
      return runInteractCommand({ url: command.url, profile: command.profile, seed: command.seed });
    case "record":
      return runRecordCommand({ url: command.url, mode: command.mode, out: command.out, live: command.live, all: command.all, cdp: command.cdp, video: command.video, videoSettings: command.videoSettings, ffmpeg: command.ffmpeg });
    case "replay":
      return runReplayCommand({ manifest: command.manifest });
    case "mcp":
      return { output: { command: "mcp", toolIds: [...AGENT_TOOL_IDS], stdio: command.stdio }, exitCode: 0 };
  }
}

export function createExecutors(): Record<(typeof AGENT_TOOL_IDS)[number], ToolExecutor> {
  const executor = async (command: CliCommand) => {
    const result = await dispatch(command);
    if (result.exitCode !== 0) throw new Error(stableStringify(result.output));
    return result.output;
  };
  const str = (value: JsonValue | undefined, fallback = "") => (typeof value === "string" ? value : fallback);
  return {
    doctor: (input) => executor({ command: "doctor", fixture: str(input.fixture) || undefined, cdp: str(input.cdp) || undefined, headless: true }),
    scrape: (input) => executor({ command: "scrape", url: str(input.url), fixture: str(input.fixture) || undefined, schema: str(input.schema) || undefined, out: str(input.out) || undefined, headless: true }),
    crawl: (input) => executor({ command: "crawl", url: str(input.url), fixture: str(input.fixture) || undefined, depth: typeof input.depth === "number" ? input.depth : 2, delay: typeof input.delay === "number" ? input.delay : 0, out: str(input.out) || undefined, headless: true }),
    interact: (input) => executor({ command: "interact", url: str(input.url), profile: (["ghost", "humanize", "plain"].includes(str(input.profile)) ? str(input.profile) : "plain") as "ghost" | "humanize" | "plain", seed: str(input.seed) || undefined, headless: true }),
    record: (input) => {
      // The agent and MCP path never goes through the command-line parser, so
      // the rule that a video needs --live is enforced here as well.
      refuseVideoWithoutLive(input.video === true, input.live === true);
      return executor({ command: "record", url: str(input.url) || undefined, mode: str(input.mode, "frames") === "screencast" ? "screencast" : "frames", out: str(input.out) || undefined, live: input.live === true, all: input.all === true, cdp: str(input.cdp) || undefined, headless: true,
        video: input.video === true,
        videoSettings: input.video === true
          ? resolveVideoSettings({ fps: typeof input.fps === "number" ? input.fps : undefined, durationMs: typeof input.durationMs === "number" ? input.durationMs : undefined })
          : undefined,
        ffmpeg: str(input.ffmpeg) || undefined });
    },
    replay: (input) => executor({ command: "replay", manifest: str(input.manifest) }),
    mcp: (input) => Promise.resolve({ command: "mcp", toolIds: [...AGENT_TOOL_IDS], stdio: input.stdio === true }),
  };
}

export async function executeCli(argv: readonly string[], io: CliIo): Promise<number> {
  try {
    const command = parseCliArgs(argv);
    if (command.command === "mcp") {
      const registry = createToolRegistry(createExecutors());
      const server = createMcpServer(registry, { write: (line) => io.out(line) });
      await server.start(lineStream(Bun.stdin.stream()));
      return 0;
    }
    const result = await dispatch(command);
    io.out(result.text ?? `${stableStringify(result.output)}\n`);
    return result.exitCode;
  } catch (error) {
    io.err(`${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
}

export async function runCli(argv: readonly string[] = process.argv.slice(2)): Promise<number> {
  return executeCli(argv, { out: (text) => process.stdout.write(text), err: (text) => process.stderr.write(text) });
}
