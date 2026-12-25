/** Deterministic evidence for `kumo record --live --video` (change.kumo.video.1). No real ffmpeg, clock or network. */

import { describe, expect, it } from "bun:test";
import { sha256Hex } from "../src/core/hash.ts";
import { createToolRegistry } from "../src/agent/tools.ts";
import { createExecutors } from "../src/cli/index.ts";
import { doctorExitCode, runDoctor } from "../src/core/doctor.ts";
import { parseCliArgs } from "../src/cli/parse.ts";
import {
  VIDEO_DEFAULTS,
  buildFfmpegArgs,
  buildFfprobeArgs,
  buildVideoManifest,
  checkFfprobeReport,
  checkNavigation,
  encodeVideo,
  finishCapture,
  pngDimensions,
  parseFfmpegVersion,
  resolveOnPath,
  resolveVideoSettings,
  staleVideoFiles,
  videoFrameName,
  videoFramePattern,
  VIDEO_NOTE,
  TYPED_TEXT,
  parseTextTarget,
  visibleChangePlan,
  type ProcessRunner,
  type ProgramResolver,
  type VideoExpectation,
} from "../src/record/video.ts";

const expectation: VideoExpectation = { fps: 10, frameCount: 40, width: 1280, height: 720 };

function matchingReport(count = 40) {
  return {
    streams: [{ codec_name: "h264", width: 1280, height: 720, r_frame_rate: "10/1", nb_frames: String(count) }],
    format: { filename: "out.mp4", size: "123456", bit_rate: "246912", duration: String(count / 10) },
  };
}

/** A PNG signature plus an IHDR chunk carrying the given size. */
function pngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  bytes.set([73, 72, 68, 82], 12); // IHDR
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

describe("test.video.args", () => {
  it("parses --live --video with explicit settings and keeps earlier record flags", () => {
    const command = parseCliArgs(["record", "http://127.0.0.1:4174/", "--live", "--video", "--fps", "12", "--duration", "5000", "--ffmpeg", "C:/tools/ffmpeg.exe", "--cdp", "http://127.0.0.1:9357"]);
    expect(command.command).toBe("record");
    if (command.command !== "record") throw new Error("expected record");
    expect(command.live).toBe(true);
    expect(command.video).toBe(true);
    expect(command.videoSettings).toEqual({ fps: 12, durationMs: 5000 });
    expect(command.ffmpeg).toBe("C:/tools/ffmpeg.exe");
    expect(command.cdp).toBe("http://127.0.0.1:9357");
  });

  it("defaults the video settings and leaves --record frames usable without video", () => {
    const command = parseCliArgs(["record", "http://127.0.0.1:4174/", "--record", "frames"]);
    if (command.command !== "record") throw new Error("expected record");
    expect(command.video).toBe(false);
    expect(command.videoSettings).toBe(undefined);
    const live = parseCliArgs(["record", "http://127.0.0.1:4174/", "--live", "--video"]);
    if (live.command !== "record") throw new Error("expected record");
    expect(live.videoSettings).toEqual({ fps: VIDEO_DEFAULTS.fps, durationMs: VIDEO_DEFAULTS.durationMs });
  });

  it("refuses --video without --live and with --all, so nothing labelled video skips real capture", () => {
    expect(() => parseCliArgs(["record", "http://127.0.0.1:4174/", "--video"])).toThrow(/--video requires --live/);
    expect(() => parseCliArgs(["record", "*", "--live", "--video"])).toThrow(/--all cannot be combined with --video/);
  });

  it("rejects settings that could produce a video too short or too small to be worth watching", () => {
    expect(() => parseCliArgs(["record", "http://127.0.0.1:4174/", "--live", "--video", "--duration", "2000"])).toThrow(/at least 3000/);
    expect(() => parseCliArgs(["record", "http://127.0.0.1:4174/", "--live", "--video", "--fps", "0"])).toThrow(/fps/);
    expect(() => parseCliArgs(["record", "http://127.0.0.1:4174/", "--live", "--video", "--fps", "7.5"])).toThrow(/integer/);
    expect(() => parseCliArgs(["record", "http://127.0.0.1:4174/", "--live", "--video", "--fps", "abc"])).toThrow(/number/);
  });

  it("resolveVideoSettings enforces the watchable minimum: 30 frames in 3 seconds", () => {
    expect(resolveVideoSettings({})).toEqual({ fps: 10, durationMs: 4000 });
    expect(() => resolveVideoSettings({ fps: 9, durationMs: 3000 })).toThrow(/30 frames/);
    expect(resolveVideoSettings({ fps: 10, durationMs: 3000 })).toEqual({ fps: 10, durationMs: 3000 });
  });

  it("resolves ffmpeg from an explicit path before PATH, with and without a Windows extension", async () => {
    const present = new Set(["C:/tools/ffmpeg.exe", "C:/bin/ffprobe.exe"]);
    const exists = async (path: string) => present.has(path);
    expect(await resolveOnPath("ffmpeg", "C:/tools/ffmpeg.exe", exists, () => "C:/other;C:/tools")).toBe("C:/tools/ffmpeg.exe");
    expect(await resolveOnPath("ffmpeg", undefined, exists, () => "C:/other;C:/tools")).toBe("C:/tools/ffmpeg.exe");
    expect(await resolveOnPath("ffmpeg", undefined, exists, () => "")).toBe(undefined);
    let message = "";
    try {
      await resolveOnPath("ffmpeg", "C:/missing/ffmpeg.exe", exists, () => "");
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain("not found at C:/missing/ffmpeg.exe");
  });
});

describe("test.video.manifest", () => {
  it("says deterministic:false and states the file is a capture of one run, with measured settings", () => {
    const manifest = buildVideoManifest({
      target: "http://127.0.0.1:4174/",
      videoPath: "storage/record/session.mp4",
      framePattern: videoFramePattern(),
      fps: 10,
      width: 1280,
      height: 720,
      frameCount: 40,
      captureMs: 4120,
      firstLastFrameDiffer: true,
      sha256: "a".repeat(64),
      ffprobe: { streams: [], format: {} },
    });
    expect(manifest.deterministic).toBe(false);
    expect(manifest.note).toContain("capture of one run");
    expect(manifest.note).toBe(VIDEO_NOTE);
    expect(manifest.video).toEqual({ path: "storage/record/session.mp4", sha256: "a".repeat(64) });
    expect(manifest.capture).toEqual({ source: "Page.captureScreenshot", framePattern: "frame-%04d.png", fps: 10, width: 1280, height: 720, frameCount: 40, captureMs: 4120, firstLastFrameDiffer: true });
    expect(manifest.ffprobe).toEqual({ streams: [], format: {} });
    expect(manifest.status).toBe("verified");
  });

  it("is a pure function: the same input gives the same bytes and no clock is read", () => {
    const input = { target: "http://127.0.0.1:4174/", videoPath: "storage/record/session.mp4", framePattern: videoFramePattern(), fps: 10, width: 1280, height: 720, frameCount: 40, captureMs: 4000, firstLastFrameDiffer: false, sha256: "b".repeat(64), ffprobe: { streams: [], format: {} } };
    const originalNow = Date.now;
    let clockReads = 0;
    Date.now = () => {
      clockReads += 1;
      return originalNow();
    };
    try {
      expect(JSON.stringify(buildVideoManifest(input))).toBe(JSON.stringify(buildVideoManifest(input)));
    } finally {
      Date.now = originalNow;
    }
    expect(clockReads).toBe(0);
    expect(videoFrameName(7)).toBe("frame-0007.png");
    expect(videoFramePattern()).toBe("frame-%04d.png");
  });

  it("reads the resolution from the PNG header instead of guessing it", () => {
    expect(pngDimensions(pngHeader(1280, 720))).toEqual({ width: 1280, height: 720 });
    expect(() => pngDimensions(new Uint8Array(33))).toThrow(/not a PNG/);
  });

  it("reads the ffmpeg version from its first output line", () => {
    expect(parseFfmpegVersion("ffmpeg version 9.0.2-full_build-www.gyan.dev Copyright (c) 2000-2026\nbuilt on ...")).toBe("9.0.2-full_build-www.gyan.dev");
    expect(parseFfmpegVersion("")).toBe("");
  });
});

describe("test.video.visible-change", () => {
  it("clicks the page's text control and gives it text when there is one", () => {
    const plan = visibleChangePlan({ x: 640, y: 125 }, { width: 1280, height: 720 });
    expect(plan).toEqual([
      { method: "Input.dispatchMouseEvent", params: { type: "mouseMoved", x: 640, y: 125 } },
      { method: "Input.dispatchMouseEvent", params: { type: "mousePressed", x: 640, y: 125, button: "left", clickCount: 1 } },
      { method: "Input.dispatchMouseEvent", params: { type: "mouseReleased", x: 640, y: 125, button: "left", clickCount: 1 } },
      { method: "Input.insertText", params: { text: TYPED_TEXT } },
    ]);
  });

  it("falls back to mouse-wheel scrolling at the viewport centre for a page without a text control", () => {
    const plan = visibleChangePlan(null, { width: 1280, height: 720 });
    expect(plan).toHaveLength(3);
    expect(plan.every((step) => step.method === "Input.dispatchMouseEvent")).toBe(true);
    expect(plan[0]!.params).toEqual({ type: "mouseWheel", x: 640, y: 360, deltaX: 0, deltaY: 400 });
  });

  it("reads the control's centre and rejects anything that is not a finite point", () => {
    expect(parseTextTarget({ x: 10.5, y: 20 })).toEqual({ x: 10.5, y: 20 });
    expect(parseTextTarget(null)).toBe(null);
    expect(parseTextTarget({ x: "10", y: 20 })).toBe(null);
    expect(parseTextTarget([10, 20])).toBe(null);
  });
});

describe("test.video.doctor", () => {
  const base = { fixtureDir: "tests/fixtures/site", browserProbe: async (endpoint: string) => ({ available: false, endpoint, detail: "no browser (fixture probe)" }) };

  it("reports ffmpeg as found with its version when it can be started", async () => {
    const lines = await runDoctor({ ...base, ffmpegPath: "package.json", ffmpegProbe: async () => "9.0.2", searchPath: () => "" });
    const line = lines.find((item) => item.check === "ffmpeg");
    expect(line?.status).toBe("pass");
    expect(line?.detail).toContain("version 9.0.2");
    expect(doctorExitCode(lines)).toBe(0);
  });

  it("reports ffmpeg as missing, without failing, when it is nowhere to be found", async () => {
    const lines = await runDoctor({ ...base, searchPath: () => "" });
    const line = lines.find((item) => item.check === "ffmpeg");
    expect(line?.status).toBe("missing");
    expect(line?.detail).toContain("--ffmpeg");
    expect(doctorExitCode(lines)).toBe(0);
  });
});

describe("test.video.ffmpeg-args", () => {
  it("builds the documented libx264 command and nothing else", () => {
    expect(buildFfmpegArgs({ framePattern: "frame-%04d.png", fps: 10, out: "session.mp4" })).toEqual([
      "-framerate", "10",
      "-i", "frame-%04d.png",
      "-c:v", "libx264",
      "-pix_fmt", "yuv420p",
      "-movflags", "+faststart",
      "session.mp4",
    ]);
  });

  it("builds the documented ffprobe query", () => {
    expect(buildFfprobeArgs("session.mp4")).toEqual([
      "-v", "error",
      "-show_entries", "stream=codec_name,width,height,r_frame_rate,nb_frames",
      "-show_entries", "format=duration,size",
      "-of", "json",
      "session.mp4",
    ]);
  });
});

describe("test.video.ffprobe", () => {
  it("accepts a report that matches what was captured", () => {
    const check = checkFfprobeReport(expectation, matchingReport());
    expect(check).toEqual({ codec: "h264", width: 1280, height: 720, frameRate: "10/1", frames: 40, durationSeconds: 4, sizeBytes: 123456 });
  });

  it("fails loudly on every disagreement", () => {
    expect(() => checkFfprobeReport(expectation, { streams: [], format: {} })).toThrow(/no video stream/);
    const codec = matchingReport();
    codec.streams[0]!.codec_name = "mpeg4";
    expect(() => checkFfprobeReport(expectation, codec)).toThrow(/codec_name/);
    const size = matchingReport();
    size.streams[0]!.width = 1279;
    expect(() => checkFfprobeReport(expectation, size)).toThrow(/width/);
    const rate = matchingReport();
    rate.streams[0]!.r_frame_rate = "30/1";
    expect(() => checkFfprobeReport(expectation, rate)).toThrow(/r_frame_rate/);
    const frames = matchingReport(39);
    expect(() => checkFfprobeReport(expectation, frames)).toThrow(/nb_frames/);
    const duration = matchingReport();
    duration.format.duration = "1";
    expect(() => checkFfprobeReport(expectation, duration)).toThrow(/duration/);
    expect(() => checkFfprobeReport(expectation, null)).toThrow(/ffprobe/);
  });

  it("accepts a frame rate written as an equivalent fraction", () => {
    const report = matchingReport();
    report.streams[0]!.r_frame_rate = "20/2";
    expect(checkFfprobeReport(expectation, report).frameRate).toBe("20/2");
  });
});

describe("test.video.encode", () => {
  const encodeInput = { ffmpeg: "ffmpeg", ffprobe: "ffprobe", framePattern: "frame-%04d.png", fps: 10, frameCount: 40, width: 1280, height: 720, out: "session.mp4" };

  /** Proves the unit tests never reach a real process: any spawn attempt fails the test. */
  async function withSpawnGuard<T>(run: () => Promise<T>): Promise<T> {
    const original = Bun.spawn;
    let spawned = 0;
    (Bun.spawn as unknown as typeof Bun.spawn) = (() => {
      spawned += 1;
      throw new Error("unit test attempted a real process spawn");
    }) as typeof Bun.spawn;
    try {
      return await run();
    } finally {
      (Bun.spawn as unknown as typeof Bun.spawn) = original;
    }
  }

  it("runs the documented ffmpeg and ffprobe commands through the injected runner", async () => {
    const calls: Array<{ command: string; args: string[] }> = [];
    const run: ProcessRunner = async (command, args) => {
      calls.push({ command, args: [...args] });
      return command === "ffmpeg"
        ? { exitCode: 0, stdout: "", stderr: "encoded" }
        : { exitCode: 0, stdout: JSON.stringify(matchingReport()), stderr: "" };
    };
    const result = await withSpawnGuard(() => encodeVideo(encodeInput, run));
    expect(calls.map((call) => call.command)).toEqual(["ffmpeg", "ffprobe"]);
    expect(calls[0]!.args).toEqual(buildFfmpegArgs({ framePattern: "frame-%04d.png", fps: 10, out: "session.mp4" }));
    expect(calls[1]!.args).toEqual(buildFfprobeArgs("session.mp4"));
    expect(result.check.frames).toBe(40);
    expect(result.check.codec).toBe("h264");
  });

  it("fails when ffmpeg reports failure", async () => {
    const run: ProcessRunner = async (command) => ({ exitCode: command === "ffmpeg" ? 1 : 0, stdout: "", stderr: "libx264 not found" });
    let message = "";
    try {
      await withSpawnGuard(() => encodeVideo(encodeInput, run));
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain("ffmpeg exited with code 1");
    expect(message).toContain("libx264 not found");
  });

  it("fails when the injected encoder does nothing and ffprobe cannot describe a video", async () => {
    const run: ProcessRunner = async () => ({ exitCode: 0, stdout: "", stderr: "" });
    let message = "";
    try {
      await withSpawnGuard(() => encodeVideo(encodeInput, run));
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain("ffprobe");
  });

  it("fails when ffprobe disagrees with the capture", async () => {
    const short = matchingReport(12);
    const run: ProcessRunner = async (command) => ({ exitCode: 0, stdout: command === "ffprobe" ? JSON.stringify(short) : "", stderr: "" });
    let message = "";
    try {
      await withSpawnGuard(() => encodeVideo(encodeInput, run));
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain("nb_frames 12 != 40");
  });
});

/** A frame with a real PNG header carrying the viewport size; the fill tells frames apart. */
function capturedFrame(fill: number): Uint8Array {
  const bytes = new Uint8Array(64);
  bytes.set(pngHeader(1280, 720));
  bytes.fill(fill, 33);
  return bytes;
}

const TARGET = "http://127.0.0.1:4174/";

function captureOf(first: Uint8Array, last: Uint8Array) {
  return { target: TARGET, framePattern: "C:/out/storage/record/frame-%04d.png", out: "C:/out/storage/record/session.mp4", fps: 10, frameCount: 40, first, last };
}

/** Injected program lookup and process runner for the capture's finishing step. */
function harness(options: { ffmpegMissing?: boolean; ffprobeMissing?: boolean; ffprobeExit?: number } = {}) {
  const calls: Array<{ command: string; args: string[] }> = [];
  const resolve: ProgramResolver = async (command) => {
    if (command === "ffmpeg") return options.ffmpegMissing ? undefined : "C:/tools/ffmpeg.exe";
    return options.ffprobeMissing ? undefined : "C:/tools/ffprobe.exe";
  };
  const run: ProcessRunner = async (command, args) => {
    calls.push({ command, args: [...args] });
    if (command === "C:/tools/ffmpeg.exe") return { exitCode: 0, stdout: "", stderr: "" };
    return { exitCode: options.ffprobeExit ?? 0, stdout: JSON.stringify(matchingReport(40)), stderr: "probe failed" };
  };
  const file = new Uint8Array([1, 2, 3, 4]);
  return { calls, file, deps: { resolve, run, readFile: async () => file } };
}

async function refusal(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

describe("test.video.refusals", () => {
  it("refuses a failed navigation, and accepts a successful one", () => {
    expect(() => checkNavigation({ frameId: "1", loaderId: "2" }, TARGET)).not.toThrow();
    expect(() => checkNavigation({ frameId: "1", errorText: "net::ERR_CONNECTION_REFUSED" }, TARGET)).toThrow(
      /navigation to http:\/\/127\.0\.0\.1:4174\/ failed: net::ERR_CONNECTION_REFUSED; refusing to encode an error page as a video/,
    );
  });

  it("refuses a capture whose first and last frames are identical, before ffmpeg is started", async () => {
    const h = harness();
    const unchanged = capturedFrame(7);
    expect(await refusal(finishCapture(captureOf(unchanged, unchanged), h.deps))).toContain(
      "nothing visible changed between the first and the last frame",
    );
    expect(h.calls).toEqual([]);

    const finished = await finishCapture(captureOf(capturedFrame(7), capturedFrame(9)), h.deps);
    expect(finished.check.frames).toBe(40);
    expect(finished.sha256).toBe(sha256Hex(h.file));
    expect(h.calls.map((call) => call.command)).toEqual(["C:/tools/ffmpeg.exe", "C:/tools/ffprobe.exe"]);
  });

  it("refuses when ffmpeg is missing, before any process is started", async () => {
    const h = harness({ ffmpegMissing: true });
    expect(await refusal(finishCapture(captureOf(capturedFrame(7), capturedFrame(9)), h.deps))).toContain("ffmpeg was not found on PATH");
    expect(h.calls).toEqual([]);
  });

  it("refuses when ffprobe is missing, before any process is started", async () => {
    const h = harness({ ffprobeMissing: true });
    expect(await refusal(finishCapture(captureOf(capturedFrame(7), capturedFrame(9)), h.deps))).toContain("ffprobe was not found next to ffmpeg or on PATH");
    expect(h.calls).toEqual([]);
  });

  it("refuses when ffprobe fails after ffmpeg succeeded", async () => {
    const h = harness({ ffprobeExit: 1 });
    expect(await refusal(finishCapture(captureOf(capturedFrame(7), capturedFrame(9)), h.deps))).toContain("ffprobe exited with code 1: probe failed");
    expect(h.calls.map((call) => call.command)).toEqual(["C:/tools/ffmpeg.exe", "C:/tools/ffprobe.exe"]);
  });
});

describe("test.video.agent-path", () => {
  // Nothing listens here. If the executor reached for a browser instead of refusing the flags, the
  // error would be "no browser reachable" and the test would fail without touching a real browser.
  const closedEndpoint = "http://127.0.0.1:4999";

  it("refuses video without live in the agent and MCP executor, not only in the command-line parser", async () => {
    const result = await createToolRegistry(createExecutors()).call("record", { url: TARGET, video: true, cdp: closedEndpoint });
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result.output)).toContain("--video requires --live");
  });

  it("validates the video settings in the executor before any browser is contacted", async () => {
    const result = await createToolRegistry(createExecutors()).call("record", { url: TARGET, live: true, video: true, fps: 9, durationMs: 3000, cdp: closedEndpoint });
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result.output)).toContain("fewer than 30 frames");
  });
});

describe("test.video.stale-output", () => {
  it("clears an older video and its manifest before a new capture, so an unverified file never sits beside a verified manifest", () => {
    expect(staleVideoFiles(".")).toEqual(["./storage/record/session.mp4", "./storage/record/video-manifest.json"]);
    expect(staleVideoFiles("C:/out/")).toEqual(["C:/out/storage/record/session.mp4", "C:/out/storage/record/video-manifest.json"]);
  });
});
