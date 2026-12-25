/**
 * Video capture model for `kumo record --live --video` (change.kumo.video.1).
 *
 * Every function here is pure or takes its process calls as an argument, so the
 * unit tests run without ffmpeg, a clock or a network. The frames are real page
 * pixels taken through CDP `Page.captureScreenshot`; the encoder is the external
 * `ffmpeg` program. Nothing in this file is deterministic and nothing it
 * describes is ever labelled deterministic.
 */

import { sha256Hex } from "../core/hash.ts";

export const VIDEO_DEFAULTS = { fps: 10, durationMs: 4000, width: 1280, height: 720 } as const;

/** The least a video must contain before it is worth watching: 30 frames over 3 seconds. */
export const VIDEO_MINIMUM = { durationMs: 3000, frames: 30 } as const;

export interface VideoSettings {
  fps: number;
  durationMs: number;
}

/** Validates capture settings. Throws rather than producing a video too short to be worth watching. */
export function resolveVideoSettings(input: { fps?: number; durationMs?: number }): VideoSettings {
  const fps = input.fps ?? VIDEO_DEFAULTS.fps;
  const durationMs = input.durationMs ?? VIDEO_DEFAULTS.durationMs;
  if (!Number.isInteger(fps) || fps <= 0 || fps > 60) {
    throw new Error(`--fps must be an integer between 1 and 60, received ${input.fps ?? "(default)"}`);
  }
  if (!Number.isFinite(durationMs) || durationMs < VIDEO_MINIMUM.durationMs) {
    throw new Error(`--duration must be at least ${VIDEO_MINIMUM.durationMs} milliseconds, received ${input.durationMs ?? "(default)"}`);
  }
  if ((durationMs / 1000) * fps < VIDEO_MINIMUM.frames) {
    throw new Error(`--fps ${fps} for ${durationMs}ms records fewer than ${VIDEO_MINIMUM.frames} frames; raise --fps or --duration`);
  }
  return { fps, durationMs };
}

export function videoFramePattern(): string {
  return "frame-%04d.png";
}

export function videoFrameName(index: number): string {
  return `frame-${String(index).padStart(4, "0")}.png`;
}

/** `ffmpeg -framerate <fps> -i <frame pattern> -c:v libx264 -pix_fmt yuv420p -movflags +faststart <out.mp4>` */
export function buildFfmpegArgs(input: { framePattern: string; fps: number; out: string }): string[] {
  return ["-framerate", String(input.fps), "-i", input.framePattern, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", input.out];
}

/** `ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,nb_frames -show_entries format=duration,size -of json <file>` */
export function buildFfprobeArgs(file: string): string[] {
  return [
    "-v", "error",
    "-show_entries", "stream=codec_name,width,height,r_frame_rate,nb_frames",
    "-show_entries", "format=duration,size",
    "-of", "json",
    file,
  ];
}

export interface VideoExpectation {
  fps: number;
  frameCount: number;
  width: number;
  height: number;
}

export interface FfprobeReport {
  streams?: Array<{ codec_name?: string; width?: number; height?: number; r_frame_rate?: string; nb_frames?: string }>;
  format?: { duration?: string; size?: string };
}

/** What ffprobe reported, reduced to the fields that were compared with the capture. */
export interface VideoCheck {
  codec: string;
  width: number;
  height: number;
  frameRate: string;
  frames: number;
  durationSeconds: number;
  sizeBytes: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Compares one ffprobe answer with what was captured. Throws with every disagreement listed. */
export function checkFfprobeReport(expected: VideoExpectation, report: unknown): VideoCheck {
  if (!isRecord(report)) throw new Error("ffprobe returned no report for the encoded file");
  const streams = Array.isArray(report.streams) ? report.streams : [];
  const stream = streams.find(isRecord);
  if (!stream) throw new Error("ffprobe reports no video stream in the encoded file");
  const format = isRecord(report.format) ? report.format : {};
  const mismatches: string[] = [];

  const codec = typeof stream.codec_name === "string" ? stream.codec_name : "";
  if (codec !== "h264") mismatches.push(`codec_name ${codec || "(missing)"} != h264`);
  if (stream.width !== expected.width) mismatches.push(`width ${String(stream.width)} != ${expected.width}`);
  if (stream.height !== expected.height) mismatches.push(`height ${String(stream.height)} != ${expected.height}`);

  const frameRate = typeof stream.r_frame_rate === "string" ? stream.r_frame_rate : "";
  const [numerator, denominator] = frameRate.split("/").map(Number);
  const measuredFps = Number.isFinite(numerator) && Number.isFinite(denominator) && denominator !== 0 ? numerator / denominator : NaN;
  if (Math.abs(measuredFps - expected.fps) > 1e-6) mismatches.push(`r_frame_rate ${frameRate || "(missing)"} != ${expected.fps}/1`);

  const frames = Number(stream.nb_frames);
  if (stream.nb_frames === undefined || !Number.isInteger(frames) || frames !== expected.frameCount) {
    mismatches.push(`nb_frames ${String(stream.nb_frames)} != ${expected.frameCount}`);
  }

  const duration = Number(format.duration);
  const durationSeconds = Number.isFinite(duration) ? duration : NaN;
  const expectedDuration = expected.frameCount / expected.fps;
  // The container duration may be shorter than the last frame's presentation time by up to one frame.
  if (!(Math.abs(durationSeconds - expectedDuration) <= 1 / expected.fps + 1e-6)) {
    mismatches.push(`duration ${String(format.duration)}s is not within one frame of ${expectedDuration}s`);
  }

  if (mismatches.length) {
    throw new Error(`ffprobe disagrees with what was captured: ${mismatches.join("; ")}`);
  }
  return {
    codec,
    width: stream.width as number,
    height: stream.height as number,
    frameRate,
    frames,
    durationSeconds,
    sizeBytes: Number(format.size),
  };
}

export interface VideoManifest {
  schemaVersion: 1;
  kind: "video";
  mode: "screencast";
  deterministic: false;
  status: "verified";
  target: string;
  video: { path: string; sha256: string };
  capture: {
    source: "Page.captureScreenshot";
    framePattern: string;
    fps: number;
    width: number;
    height: number;
    frameCount: number;
    captureMs: number;
    firstLastFrameDiffer: boolean;
  };
  ffprobe: unknown;
  ffmpeg: string[];
  note: string;
}

export const VIDEO_NOTE = "This file is a capture of one run of a real page over the Chrome DevTools Protocol. It is not deterministic: another run records different frames.";

/** Builds the manifest of one encoded capture. It carries no timestamp, because it describes one run, not a reproducible artifact. */
export function buildVideoManifest(input: {
  target: string;
  videoPath: string;
  framePattern: string;
  fps: number;
  width: number;
  height: number;
  frameCount: number;
  captureMs: number;
  firstLastFrameDiffer: boolean;
  sha256: string;
  ffprobe: unknown;
  ffmpegArgs?: string[];
}): VideoManifest {
  return {
    schemaVersion: 1,
    kind: "video",
    mode: "screencast",
    deterministic: false,
    status: "verified",
    target: input.target,
    video: { path: input.videoPath, sha256: input.sha256 },
    capture: {
      source: "Page.captureScreenshot",
      framePattern: input.framePattern,
      fps: input.fps,
      width: input.width,
      height: input.height,
      frameCount: input.frameCount,
      captureMs: input.captureMs,
      firstLastFrameDiffer: input.firstLastFrameDiffer,
    },
    ffprobe: input.ffprobe,
    ffmpeg: input.ffmpegArgs ?? [],
    note: VIDEO_NOTE,
  };
}

/** Reads width and height from the PNG IHDR chunk of a real frame. */
export function pngDimensions(bytes: Uint8Array): { width: number; height: number } {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 24 || !signature.every((value, index) => bytes[index] === value)) {
    throw new Error("captured frame is not a PNG");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/**
 * Finds an external program. An explicit path wins when it exists; otherwise the
 * PATH directories are searched for the name and its Windows `.exe` form.
 */
export async function resolveOnPath(
  command: string,
  explicit: string | undefined,
  exists: (path: string) => Promise<boolean>,
  pathValue: () => string | undefined,
): Promise<string | undefined> {
  if (explicit) {
    if (await exists(explicit)) return explicit;
    throw new Error(`${command} not found at ${explicit}`);
  }
  const directories = (pathValue() ?? "").split(";").filter(Boolean);
  for (const directory of directories) {
    const base = directory.replace(/[\\/]+$/, "");
    for (const candidate of [`${base}/${command}.exe`, `${base}/${command}`]) {
      if (await exists(candidate)) return candidate;
    }
  }
  return undefined;
}

export interface ProcessResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/** One CDP input call that is sent during a capture to change what the page shows. */
export type VideoInputStep =
  | { method: "Input.dispatchMouseEvent"; params: Record<string, string | number | boolean> }
  | { method: "Input.insertText"; params: { text: string } };

export interface InputTarget {
  x: number;
  y: number;
}

/** Centre of the first visible text control on the page, as `findTextTarget` returns it; null when there is none. */
export const FIND_TEXT_TARGET = `(() => {
  const controls = Array.from(document.querySelectorAll('input:not([type=hidden]):not([type=button]):not([type=submit]), textarea, [contenteditable=""]'));
  const visible = controls.find((element) => {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== 'hidden';
  });
  if (!visible) return null;
  const rect = visible.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
})()`;

/** Reads the centre point returned by `FIND_TEXT_TARGET`. Rejects anything that is not a finite point. */
export function parseTextTarget(value: unknown): InputTarget | null {
  if (!isRecord(value) || !isRecordNumber(value.x) || !isRecordNumber(value.y)) return null;
  return { x: value.x as number, y: value.y as number };
}

function isRecordNumber(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value);
}

export const TYPED_TEXT = "kumo";

/**
 * The input that makes something visible change between the first and the last
 * frame. When the page has a text control it is clicked and given text; a page
 * without one is scrolled with the mouse wheel instead.
 */
export function visibleChangePlan(target: InputTarget | null, viewport: { width: number; height: number }): VideoInputStep[] {
  if (!target) {
    return [0, 1, 2].map((step) => ({
      method: "Input.dispatchMouseEvent" as const,
      params: { type: "mouseWheel", x: viewport.width / 2, y: viewport.height / 2, deltaX: 0, deltaY: 400 + step * 100 },
    }));
  }
  const at = { x: target.x, y: target.y, button: "left", clickCount: 1 };
  return [
    { method: "Input.dispatchMouseEvent", params: { type: "mouseMoved", x: at.x, y: at.y } },
    { method: "Input.dispatchMouseEvent", params: { type: "mousePressed", ...at } },
    { method: "Input.dispatchMouseEvent", params: { type: "mouseReleased", ...at } },
    { method: "Input.insertText", params: { text: TYPED_TEXT } },
  ];
}

/** The real process call. Only the CLI and doctor use it; unit tests inject their own runner. */
export async function runProcess(command: string, args: readonly string[]): Promise<ProcessResult> {
  const child = Bun.spawn([command, ...args], { stdout: "pipe", stderr: "pipe" }) as unknown as {
    stdout: ReadableStream<Uint8Array>;
    stderr: ReadableStream<Uint8Array>;
    exited: Promise<number>;
  };
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { exitCode, stdout, stderr };
}

/** Reads the first line of `ffmpeg -version`: `ffmpeg version <version> ...`. */
export function parseFfmpegVersion(stdout: string): string {
  const match = /^ffmpeg version (\S+)/.exec(stdout.trim());
  return match ? match[1]! : "";
}

/** `--video` is only ever a live capture. Shared by the command-line parser and the agent executor. */
export function refuseVideoWithoutLive(video: boolean, live: boolean): void {
  if (video && !live) {
    throw new Error("--video requires --live: a video is a capture of a real page, never of the deterministic renderer");
  }
}

/**
 * A refused or failed navigation still renders a page and still yields frames,
 * so its result is rejected here instead of being encoded as a "verified" video.
 */
export function checkNavigation(result: unknown, url: string): void {
  const navigationFailed = isRecord(result) && typeof result.errorText === "string" && result.errorText.length > 0;
  if (navigationFailed) { // guard:navigation
    throw new Error(`navigation to ${url} failed: ${(result as { errorText: string }).errorText}; refusing to encode an error page as a video`);
  }
}

/** Whether two captured frames differ in any byte. */
export function framesDiffer(first: Uint8Array, last: Uint8Array): boolean {
  if (first.length !== last.length) return true;
  for (let position = 0; position < first.length; position += 1) {
    if (first[position] !== last[position]) return true;
  }
  return false;
}

/** Files a new capture clears first, so a failed re-run never leaves an older manifest beside a new unverified video. */
export function staleVideoFiles(outRoot: string): string[] {
  const root = outRoot.replace(/[\\/]+$/, "") || ".";
  return [`${root}/storage/record/session.mp4`, `${root}/storage/record/video-manifest.json`];
}

/** Injected program lookup. `folder` is the directory ffmpeg was found in, searched first for ffprobe. */
export type ProgramResolver = (command: string, explicit: string | undefined, folder: string | undefined) => Promise<string | undefined>;

/** Finds ffmpeg and ffprobe. A missing program is refused before anything is encoded. */
export async function resolveEncoderPrograms(
  explicit: string | undefined,
  resolve: ProgramResolver,
): Promise<{ ffmpeg: string; ffprobe: string }> {
  const ffmpeg = await resolve("ffmpeg", explicit, undefined);
  if (!ffmpeg) { // guard:ffmpeg-missing
    throw new Error("ffmpeg was not found on PATH; install ffmpeg or pass --ffmpeg <path>");
  }
  // ffprobe ships beside ffmpeg, so the ffmpeg folder is searched first.
  const folder = ffmpeg.slice(0, Math.max(ffmpeg.lastIndexOf("/"), ffmpeg.lastIndexOf("\\")) + 1);
  const ffprobe = await resolve("ffprobe", undefined, folder);
  if (!ffprobe) { // guard:ffprobe-missing
    throw new Error("ffprobe was not found next to ffmpeg or on PATH; it ships with ffmpeg");
  }
  return { ffmpeg, ffprobe };
}

export interface FinishedCapture {
  fps: number;
  frameCount: number;
  width: number;
  height: number;
  /** Always true here: a capture whose first and last frames match is refused. */
  firstLastFrameDiffer: true;
  ffmpeg: string;
  ffprobe: string;
  ffmpegArgs: string[];
  ffprobeArgs: string[];
  report: unknown;
  check: VideoCheck;
  sha256: string;
}

/**
 * Everything that happens after the frames of one capture are on disk: the
 * frames are checked, the encoder programs are found, ffmpeg encodes, ffprobe
 * must agree with the capture, and the written file is hashed. Every refusal
 * on this path throws; nothing partial is returned.
 */
export async function finishCapture(
  input: { framePattern: string; out: string; fps: number; frameCount: number; first: Uint8Array; last: Uint8Array; ffmpeg?: string },
  deps: { resolve: ProgramResolver; run: ProcessRunner; readFile: (path: string) => Promise<Uint8Array> },
): Promise<FinishedCapture> {
  const { first, last } = input;
  if (first.length === 0) throw new Error("no frame was captured");
  const { width, height } = pngDimensions(first);
  const lastSize = pngDimensions(last);
  if (lastSize.width !== width || lastSize.height !== height) {
    throw new Error(`frame size changed during capture: ${width}x${height} then ${lastSize.width}x${lastSize.height}`);
  }
  if (width % 2 !== 0 || height % 2 !== 0) {
    throw new Error(`captured ${width}x${height} has an odd dimension; libx264 yuv420p needs even dimensions`);
  }
  const unchanged = !framesDiffer(first, last);
  if (unchanged) { // guard:identical-frames
    throw new Error("nothing visible changed between the first and the last frame; refusing to encode a still page as a video worth watching");
  }

  const { ffmpeg, ffprobe } = await resolveEncoderPrograms(input.ffmpeg, deps.resolve);
  const encoded = await encodeVideo(
    { ffmpeg, ffprobe, framePattern: input.framePattern, fps: input.fps, frameCount: input.frameCount, width, height, out: input.out },
    deps.run,
  );
  return {
    fps: input.fps,
    frameCount: input.frameCount,
    width,
    height,
    firstLastFrameDiffer: true as const,
    ffmpeg,
    ffprobe,
    ffmpegArgs: encoded.ffmpegArgs,
    ffprobeArgs: encoded.ffprobeArgs,
    report: encoded.report,
    check: encoded.check,
    sha256: sha256Hex(await deps.readFile(input.out)),
  };
}

/** Injected process call so unit tests never start ffmpeg or ffprobe. */
export type ProcessRunner = (command: string, args: readonly string[]) => Promise<ProcessResult>;

/**
 * Encodes captured frames with the external ffmpeg and then asks ffprobe what
 * was written. Returns only when ffprobe agrees with the capture; any
 * disagreement, failed process or missing answer throws.
 */
export async function encodeVideo(
  input: { ffmpeg: string; ffprobe: string; framePattern: string; fps: number; frameCount: number; width: number; height: number; out: string },
  run: ProcessRunner,
): Promise<{ ffmpegArgs: string[]; ffprobeArgs: string[]; ffprobeJson: string; report: unknown; check: VideoCheck }> {
  const ffmpegArgs = buildFfmpegArgs({ framePattern: input.framePattern, fps: input.fps, out: input.out });
  const encoded = await run(input.ffmpeg, ffmpegArgs);
  if (encoded.exitCode !== 0) { // guard:ffmpeg-failing
    throw new Error(`ffmpeg exited with code ${encoded.exitCode}: ${encoded.stderr.trim() || encoded.stdout.trim() || "(no output)"}`);
  }

  const ffprobeArgs = buildFfprobeArgs(input.out);
  const probed = await run(input.ffprobe, ffprobeArgs);
  if (probed.exitCode !== 0) { // guard:ffprobe-failing
    throw new Error(`ffprobe exited with code ${probed.exitCode}: ${probed.stderr.trim() || "(no output)"}`);
  }
  let report: unknown;
  try {
    report = JSON.parse(probed.stdout);
  } catch (error) {
    throw new Error(`ffprobe did not return JSON (${error instanceof Error ? error.message : String(error)}): ${probed.stdout.slice(0, 200)}`);
  }
  const check = checkFfprobeReport(
    { fps: input.fps, frameCount: input.frameCount, width: input.width, height: input.height },
    report,
  );
  return { ffmpegArgs, ffprobeArgs, ffprobeJson: probed.stdout, report, check };
}
