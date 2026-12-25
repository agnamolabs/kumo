/** CLI + tool executor. Every command id is a stable agent/MCP tool id. */

import { AGENT_TOOL_IDS, createToolRegistry, type ToolExecutor } from "../agent/tools.ts";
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

async function runDoctorCommand(input: { fixture?: string; cdp?: string }): Promise<CommandResult> {
  const lines = await runDoctor({ fixtureDir: input.fixture, cdpEndpoint: input.cdp });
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

async function runRecordCommand(input: { url: string; mode: "frames" | "screencast"; out?: string }): Promise<CommandResult> {
  const outDir = input.out ?? ".";
  const { profile } = buildTrace({ profile: "ghost", seed: "record-seed" });
  const events = profile.trace().events();
  const frames = events.slice(0, 12).map((event, index) => ({
    index,
    elements: [
      { id: "url", kind: "text" as const, x: 16, y: 16, value: input.url },
      { id: "event", kind: "text" as const, x: 16, y: 36 + index * 12, value: `${event.type}:${index}` },
    ],
  }));
  const manifest = createFrameManifest({
    composition: { id: "kumo-session", fps: 30, width: 800, height: 450, durationInFrames: frames.length },
    frames,
    props: { url: input.url, mode: "frames" },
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

  // Native capture requires a browser and user consent. The descriptor is always
  // explicit about being non-deterministic and never silently becomes frame mode.
  const descriptor = {
    schemaVersion: 1,
    mode: "screencast",
    deterministic: false,
    status: "awaiting-capture",
    mimeCandidates: ["video/webm;codecs=vp9", "video/webm", "video/mp4"],
    note: "getDisplayMedia() and MediaRecorder require a real browser session; no live capture in fixture mode",
    target: input.url,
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

export async function dispatch(command: CliCommand): Promise<CommandResult> {
  switch (command.command) {
    case "doctor":
      return runDoctorCommand({ fixture: command.fixture, cdp: command.cdp });
    case "scrape":
      return runScrapeCommand({ url: command.url, fixture: command.fixture, schema: command.schema, out: command.out });
    case "crawl":
      return runCrawlCommand({ url: command.url, fixture: command.fixture, depth: command.depth, delay: command.delay, out: command.out });
    case "interact":
      return runInteractCommand({ url: command.url, profile: command.profile, seed: command.seed });
    case "record":
      return runRecordCommand({ url: command.url, mode: command.mode, out: command.out });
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
    record: (input) => executor({ command: "record", url: str(input.url), mode: str(input.mode, "frames") === "screencast" ? "screencast" : "frames", out: str(input.out) || undefined, headless: true }),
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
