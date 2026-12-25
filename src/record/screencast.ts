/**
 * Native screencast capture mode. This is a thin, injectable wrapper around a
 * display-media prompt and a MediaRecorder-like object. It is deliberately
 * separate from the deterministic frame renderer: capture records real-time
 * output and is NEVER labeled deterministic. No browser global is touched at
 * import time — every platform handle is supplied by the caller.
 */

export type ScreencastCapabilities = { supported: boolean; mimeType: string };

/** Opaque capture handle. Tests inject a plain object; no DOM types are required. */
export interface MediaStreamLike {
  readonly id?: string;
}

/** Minimal MediaRecorder contract needed by Kumo's capture wrapper. */
export interface RecorderLike {
  start(timeslice?: number): void;
  stop(): void;
  pause(): void;
  resume(): void;
  requestData(): void;
  ondataavailable: ((event: { data: Uint8Array }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  readonly state?: string;
}

export interface ScreencastRecorderDeps {
  displayMedia: () => Promise<MediaStreamLike>;
  recorderFactory: (stream: MediaStreamLike, options: { mimeType: string }) => RecorderLike;
  sink: { write(chunk: Uint8Array): void | Promise<void> };
  mimeType?: string;
  /** Optional clock injection so deterministic tests never need Date.now. */
  now?: () => number;
}

export interface ScreencastRecorder {
  record(): Promise<{ mimeType: string; startedAt: number }>;
  stop(): Promise<{ chunks: number; deterministic: false; note: string }>;
}

const DEFAULT_MIME_TYPES: readonly string[] = ["video/webm;codecs=vp9", "video/webm", "video/mp4"];
const DEFAULT_MIME_TYPE = "video/webm";

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Picks the first MIME type the injected capability probe reports as supported. */
export function checkScreencastSupport(
  mediaRecorderLike: { isTypeSupported(type: string): boolean },
  preferred?: string[],
): ScreencastCapabilities {
  const candidates = preferred && preferred.length > 0 ? preferred : DEFAULT_MIME_TYPES;
  if (!mediaRecorderLike || typeof mediaRecorderLike.isTypeSupported !== "function") {
    return { supported: false, mimeType: "" };
  }
  for (const type of candidates) {
    try {
      if (mediaRecorderLike.isTypeSupported(type)) return { supported: true, mimeType: type };
    } catch {
      // A probe that throws for one type is skipped; later candidates still apply.
    }
  }
  return { supported: false, mimeType: "" };
}

/**
 * Creates a capture recorder. A denied display-media prompt throws an explicit
 * error; there is no silent fallback to deterministic frame rendering.
 */
export function createScreencastRecorder(deps: ScreencastRecorderDeps): ScreencastRecorder {
  if (!deps || typeof deps.displayMedia !== "function" || typeof deps.recorderFactory !== "function") {
    throw new Error("Kumo screencast: displayMedia and recorderFactory are required");
  }
  if (!deps.sink || typeof deps.sink.write !== "function") {
    throw new Error("Kumo screencast: a sink with write(chunk) is required");
  }

  const mimeType = deps.mimeType ?? DEFAULT_MIME_TYPE;
  const now = deps.now ?? (() => Date.now());
  let recorder: RecorderLike | null = null;
  let active = false;
  let pending: Promise<void>[] = [];
  let chunks = 0;

  const handleData = (event: { data: Uint8Array }): void => {
    const data = event.data instanceof Uint8Array ? event.data : new Uint8Array(event.data);
    chunks += 1;
    const written = deps.sink.write(data);
    if (written && typeof (written as Promise<void>).then === "function") {
      pending.push(written as Promise<void>);
    }
  };

  return {
    async record(): Promise<{ mimeType: string; startedAt: number }> {
      if (active) throw new Error("Kumo screencast: a recording is already in progress");
      pending = [];
      chunks = 0;

      let stream: MediaStreamLike;
      try {
        stream = await deps.displayMedia();
      } catch (error) {
        throw new Error(`Kumo screencast: display capture permission denied or unavailable: ${describeError(error)}`);
      }
      if (!stream) throw new Error("Kumo screencast: display capture returned no stream");

      let created: RecorderLike;
      try {
        created = deps.recorderFactory(stream, { mimeType });
      } catch (error) {
        throw new Error(`Kumo screencast: recorder creation failed: ${describeError(error)}`);
      }
      if (!created) throw new Error("Kumo screencast: recorderFactory returned no recorder");

      created.ondataavailable = handleData;
      created.onerror = () => {
        // Error detail is intentionally not treated as frame data. stop() still
        // reports the truthful, non-deterministic metadata.
      };
      try {
        created.start();
      } catch (error) {
        throw new Error(`Kumo screencast: recorder start failed: ${describeError(error)}`);
      }

      recorder = created;
      active = true;
      return { mimeType, startedAt: now() };
    },

    async stop(): Promise<{ chunks: number; deterministic: false; note: string }> {
      if (!active || !recorder) throw new Error("Kumo screencast: no active recording to stop");
      const current = recorder;
      try {
        current.stop();
      } catch (error) {
        throw new Error(`Kumo screencast: recorder stop failed: ${describeError(error)}`);
      }
      active = false;
      recorder = null;
      await Promise.all(pending);
      return {
        chunks,
        deterministic: false,
        note: "Screencast captures real-time browser output and is not deterministic; no frame-addressable replay is implied.",
      };
    },
  };
}
