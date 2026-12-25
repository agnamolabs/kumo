/**
 * Replay reads a frame manifest and re-renders every frame from its index.
 * It needs no live browser, no crawl, no clock and no randomness: replaying a
 * manifest is pure and can run in a bare Bun process.
 */

import type { CompositionSpec, FrameManifest } from "./manifest.ts";
import { renderFrame, type RenderedFrame } from "./renderer.ts";

export function replay(manifest: FrameManifest): {
  composition: CompositionSpec;
  frames: RenderedFrame[];
  trace: Array<{ index: number; hash: string }>;
} {
  const frames = manifest.frames
    .map((frame) => renderFrame(manifest, frame.index))
    .sort((a, b) => a.index - b.index);
  return {
    composition: manifest.composition,
    frames,
    trace: frames.map((frame) => ({ index: frame.index, hash: frame.hash })),
  };
}

/** Single-frame replay path, delegated directly to the pure renderer. */
export function replayFrame(manifest: FrameManifest, index: number): RenderedFrame {
  return renderFrame(manifest, index);
}
