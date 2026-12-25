/** Public Kumo record surface: deterministic frame mode + native screencast mode. */

export type { FrameElement, FrameSpec, CompositionSpec, FrameManifest } from "./manifest.ts";
export { createFrameManifest, serializeManifest, parseManifest } from "./manifest.ts";

export type { RenderedFrame, FrameRange, FrameEncoder } from "./renderer.ts";
export {
  renderFrame,
  renderFrameRange,
  exportImageSequence,
  createEncoder,
  encodeSequence,
} from "./renderer.ts";

export type {
  ScreencastCapabilities,
  MediaStreamLike,
  RecorderLike,
  ScreencastRecorderDeps,
  ScreencastRecorder,
} from "./screencast.ts";
export { checkScreencastSupport, createScreencastRecorder } from "./screencast.ts";

export { replay, replayFrame } from "./replay.ts";

export type {
  VideoSettings,
  VideoExpectation,
  VideoCheck,
  VideoManifest,
  FfprobeReport,
  FinishedCapture,
  ProcessResult,
  ProcessRunner,
  ProgramResolver,
} from "./video.ts";
export {
  VIDEO_DEFAULTS,
  VIDEO_MINIMUM,
  VIDEO_NOTE,
  FIND_TEXT_TARGET,
  TYPED_TEXT,
  buildFfmpegArgs,
  buildFfprobeArgs,
  buildVideoManifest,
  checkFfprobeReport,
  checkNavigation,
  encodeVideo,
  finishCapture,
  framesDiffer,
  parseFfmpegVersion,
  parseTextTarget,
  pngDimensions,
  refuseVideoWithoutLive,
  resolveEncoderPrograms,
  resolveOnPath,
  resolveVideoSettings,
  runProcess,
  staleVideoFiles,
  videoFrameName,
  videoFramePattern,
  visibleChangePlan,
} from "./video.ts";
