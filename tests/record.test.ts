/** Deterministic evidence for the Kumo record module (change.kumo.p3.human-record.1). */

import { describe, expect, it } from "bun:test";
import {
  checkScreencastSupport,
  createEncoder,
  createFrameManifest,
  createScreencastRecorder,
  encodeSequence,
  exportImageSequence,
  parseManifest,
  renderFrame,
  renderFrameRange,
  replay,
  replayFrame,
  serializeManifest,
  type CompositionSpec,
  type FrameSpec,
  type MediaStreamLike,
  type RecorderLike,
} from "../src/record/index.ts";

function composition(): CompositionSpec {
  return { id: "fixture", fps: 24, width: 320, height: 240, durationInFrames: 3 };
}

/** Three frames: two text elements and one trace element, all from fixed numbers. */
function frames(): FrameSpec[] {
  return [
    {
      index: 2,
      elements: [{ id: "path", kind: "trace", x: 0, y: 0, value: "M0,0 L5,5" }],
    },
    {
      index: 0,
      elements: [{ id: "title", kind: "text", x: 10, y: 20, value: "Alpha & <Beta>" }],
    },
    {
      index: 1,
      elements: [{ id: "subtitle", kind: "text", x: 12, y: 40, value: "Gamma" }],
    },
  ];
}

function manifest() {
  return createFrameManifest({ composition: composition(), frames: frames(), props: { scene: "fixture", seed: 42 } });
}

describe("test.record.frames", () => {
  it("serializes twice byte-identically and round-trips through parse", () => {
    const first = serializeManifest(manifest());
    const second = serializeManifest(manifest());
    expect(first).toBe(second);
    expect(first.endsWith("\n")).toBe(true);
    expect(parseManifest(first)).toEqual(manifest());
  });

  it("rejects duplicate and out-of-range frame indexes", () => {
    expect(() =>
      createFrameManifest({
        composition: composition(),
        frames: [
          { index: 0, elements: [] },
          { index: 0, elements: [] },
        ],
      }),
    ).toThrow(/duplicate/i);
    expect(() =>
      createFrameManifest({ composition: composition(), frames: [{ index: 3, elements: [] }] }),
    ).toThrow(/outside/i);
    expect(() =>
      createFrameManifest({ composition: composition(), frames: [{ index: -1, elements: [] }] }),
    ).toThrow(/outside/i);
  });

  it("renderFrame is pure per index, escapes text and differs across frames", () => {
    const m = manifest();
    const a = renderFrame(m, 0);
    const b = renderFrame(m, 0);
    expect(a).toEqual(b);
    expect(a.svg).toBe(b.svg);
    expect(a.hash).toBe(b.hash);
    expect(a.svg).toContain("Alpha &amp; &lt;Beta&gt;");
    expect(a.svg).toContain('data-kind="text"');

    const c = renderFrame(m, 1);
    const d = renderFrame(m, 2);
    expect(c.hash).not.toBe(a.hash);
    expect(d.hash).not.toBe(a.hash);
    expect(d.hash).not.toBe(c.hash);
    expect(d.svg).toContain('data-kind="trace"');
  });

  it("renderFrameRange is inclusive and invalid indexes throw", () => {
    const m = manifest();
    expect(renderFrameRange(m, 0, 1).map((frame) => frame.index)).toEqual([0, 1]);
    expect(() => renderFrame(m, 99)).toThrow();
    expect(() => renderFrameRange(m, 2, 1)).toThrow();
  });

  it("image sequence data URLs are stable and decode to the rendered SVG bytes", () => {
    const m = manifest();
    const first = exportImageSequence(m);
    const second = exportImageSequence(m);
    expect(first).toEqual(second);
    expect(first.map((item) => item.index)).toEqual([0, 1, 2]);
    const prefix = "data:image/svg+xml;base64,";
    for (const item of first) {
      expect(item.dataUrl.startsWith(prefix)).toBe(true);
      const binary = atob(item.dataUrl.slice(prefix.length));
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      const decoded = new TextDecoder().decode(bytes);
      expect(decoded).toBe(renderFrame(m, item.index).svg);
      expect(item.hash).toBe(renderFrame(m, item.index).hash);
    }
  });

  it("feeds an inclusive range to a pluggable encoder", () => {
    const m = manifest();
    createEncoder("test-lengths", (rendered) => new Uint8Array(rendered.map((frame) => frame.svg.length % 256)));
    expect(encodeSequence(m, "test-lengths", { from: 0, to: 1 }).length).toBe(2);
    expect(() => encodeSequence(m, "not-registered")).toThrow(/unknown encoder/i);
  });
});

describe("test.record.replay", () => {
  it("returns frames in index order with hashes matching the renderer", () => {
    const m = manifest();
    const result = replay(m);
    expect(result.composition).toEqual(m.composition);
    expect(result.frames.map((frame) => frame.index)).toEqual([0, 1, 2]);
    expect(result.trace).toEqual(result.frames.map((frame) => ({ index: frame.index, hash: frame.hash })));
    for (const frame of result.frames) {
      expect(frame.hash).toBe(renderFrame(m, frame.index).hash);
    }
    expect(replayFrame(m, 1)).toEqual(renderFrame(m, 1));
  });

  it("is pure and needs no network or browser handle", () => {
    const m = manifest();
    const originalFetch = globalThis.fetch;
    let networkTouched = false;
    globalThis.fetch = (() => {
      networkTouched = true;
      throw new Error("replay must not use the network");
    }) as typeof fetch;
    try {
      expect(replay(m)).toEqual(replay(m));
    } finally {
      globalThis.fetch = originalFetch;
    }
    expect(networkTouched).toBe(false);
  });
});

function fakeRecorder(): RecorderLike {
  return {
    start() {},
    stop() {
      this.ondataavailable?.({ data: new Uint8Array([1, 2, 3]) });
      this.ondataavailable?.({ data: new Uint8Array([4, 5]) });
    },
    pause() {},
    resume() {},
    requestData() {},
    ondataavailable: null,
    onerror: null,
  };
}

describe("test.record.screencast", () => {
  it("selects the first supported MIME type from the preferred list", () => {
    const detector = { isTypeSupported: (type: string) => type === "video/webm;codecs=vp9" };
    expect(
      checkScreencastSupport(detector, ["video/mp4", "video/webm;codecs=vp9", "video/webm"]),
    ).toEqual({ supported: true, mimeType: "video/webm;codecs=vp9" });
    expect(checkScreencastSupport({ isTypeSupported: () => false }, ["video/mp4"])).toEqual({
      supported: false,
      mimeType: "",
    });
  });

  it("records injected chunks and reports deterministic:false", async () => {
    const stream: MediaStreamLike = { id: "fake-stream" };
    const recorder = fakeRecorder();
    const written: Uint8Array[] = [];
    let factoryChecked = false;

    const capture = createScreencastRecorder({
      displayMedia: async () => stream,
      recorderFactory: (receivedStream, options) => {
        expect(receivedStream).toBe(stream);
        expect(options.mimeType).toBe("video/webm");
        factoryChecked = true;
        return recorder;
      },
      sink: { write: (chunk) => { written.push(chunk); } },
      now: () => 1234,
    });

    expect(await capture.record()).toEqual({ mimeType: "video/webm", startedAt: 1234 });
    const stopped = await capture.stop();
    expect(factoryChecked).toBe(true);
    expect(stopped.deterministic).toBe(false);
    expect(stopped.chunks).toBe(2);
    expect(written).toEqual([new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])]);
    expect(stopped.note).toContain("not deterministic");
  });

  it("throws an explicit error when display capture permission is denied", async () => {
    const capture = createScreencastRecorder({
      displayMedia: async () => {
        throw new Error("NotAllowedError");
      },
      recorderFactory: () => fakeRecorder(),
      sink: { write: () => {} },
      now: () => 0,
    });
    let message = "";
    try {
      await capture.record();
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain("permission");
  });
});
