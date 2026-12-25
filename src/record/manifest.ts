/**
 * Deterministic frame-manifest model for Kumo.
 *
 * This reimplements the documented Remotion MODEL — a JSON-serializable
 * composition manifest, addressable frame indexes and timestamp-free ids — with
 * Kumo-owned code only. No Remotion source, assets or runtime dependency is used.
 */

import { sha256Hex } from "../core/hash.ts";
import type { JsonObject } from "../core/types.ts";

export type FrameElement = {
  id: string;
  kind: "text" | "rect" | "image" | "trace";
  x: number;
  y: number;
  width?: number;
  height?: number;
  value?: string;
  opacity?: number;
};

export type FrameSpec = { index: number; elements: FrameElement[] };

export type CompositionSpec = {
  id: string;
  fps: number;
  width: number;
  height: number;
  durationInFrames: number;
};

export type FrameManifest = {
  schemaVersion: 1;
  id: string;
  composition: CompositionSpec;
  props: JsonObject;
  frames: FrameSpec[];
};

const ELEMENT_KINDS = new Set(["text", "rect", "image", "trace"]);

function fail(message: string): never {
  throw new Error(`Kumo frame manifest: ${message}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isJsonValue(value: unknown): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (isRecord(value)) return Object.values(value).every((item) => item !== undefined && isJsonValue(item));
  return false;
}

/** Compact JSON with lexicographically sorted object keys; undefined fields are omitted. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  const object = value as Record<string, unknown>;
  const keys = Object.keys(object).filter((key) => object[key] !== undefined).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(object[key])}`).join(",")}}`;
}

function validateComposition(value: unknown): CompositionSpec {
  if (!isRecord(value)) fail("composition must be an object");
  const { id, fps, width, height, durationInFrames } = value;
  if (typeof id !== "string" || id.length === 0) fail("composition.id must be a non-empty string");
  if (!isNumber(fps) || fps <= 0) fail("composition.fps must be a positive number");
  if (!isNumber(width) || width <= 0) fail("composition.width must be a positive number");
  if (!isNumber(height) || height <= 0) fail("composition.height must be a positive number");
  if (!Number.isInteger(durationInFrames) || (durationInFrames as number) < 1) {
    fail("composition.durationInFrames must be an integer >= 1");
  }
  return { id, fps, width, height, durationInFrames: durationInFrames as number };
}

function validateElement(value: unknown, frameIndex: number, position: number): FrameElement {
  if (!isRecord(value)) fail(`frame ${frameIndex} element ${position} must be an object`);
  const { id, kind, x, y, width, height, value: elementValue, opacity } = value;
  if (typeof id !== "string" || id.length === 0) fail(`frame ${frameIndex} element ${position} has an invalid id`);
  if (typeof kind !== "string" || !ELEMENT_KINDS.has(kind)) {
    fail(`frame ${frameIndex} element ${position} has an unsupported kind`);
  }
  if (!isNumber(x) || !isNumber(y)) fail(`frame ${frameIndex} element ${position} needs numeric x and y`);
  if (width !== undefined && (!isNumber(width) || width < 0)) fail(`frame ${frameIndex} element ${position} has an invalid width`);
  if (height !== undefined && (!isNumber(height) || height < 0)) fail(`frame ${frameIndex} element ${position} has an invalid height`);
  if (opacity !== undefined && (!isNumber(opacity) || opacity < 0 || opacity > 1)) {
    fail(`frame ${frameIndex} element ${position} has an invalid opacity`);
  }
  if (elementValue !== undefined && typeof elementValue !== "string") {
    fail(`frame ${frameIndex} element ${position} has a non-string value`);
  }
  const element: FrameElement = { id, kind: kind as FrameElement["kind"], x, y };
  if (width !== undefined) element.width = width;
  if (height !== undefined) element.height = height;
  if (opacity !== undefined) element.opacity = opacity;
  if (elementValue !== undefined) element.value = elementValue;
  return element;
}

function validateFrames(value: unknown, composition: CompositionSpec): FrameSpec[] {
  if (!Array.isArray(value)) fail("frames must be an array");
  const seen = new Set<number>();
  const frames: FrameSpec[] = [];
  for (const [position, candidate] of value.entries()) {
    if (!isRecord(candidate)) fail(`frame at position ${position} must be an object`);
    const { index, elements } = candidate;
    if (!Number.isInteger(index)) fail(`frame at position ${position} has a non-integer index`);
    const frameIndex = index as number;
    if (frameIndex < 0 || frameIndex >= composition.durationInFrames) {
      fail(`frame index ${frameIndex} is outside [0, ${composition.durationInFrames - 1}]`);
    }
    if (seen.has(frameIndex)) fail(`duplicate frame index ${frameIndex}`);
    seen.add(frameIndex);
    if (!Array.isArray(elements)) fail(`frame ${frameIndex} elements must be an array`);
    frames.push({
      index: frameIndex,
      elements: elements.map((element, elementPosition) => validateElement(element, frameIndex, elementPosition)),
    });
  }
  frames.sort((a, b) => a.index - b.index);
  return frames;
}

function validateProps(value: unknown): JsonObject {
  if (value === undefined) return {};
  if (!isRecord(value) || !isJsonValue(value)) fail("props must be a JSON-serializable object");
  return { ...value } as JsonObject;
}

function validateManifest(value: unknown): FrameManifest {
  if (!isRecord(value)) fail("manifest must be an object");
  if (value.schemaVersion !== 1) fail("schemaVersion must be 1");
  if (typeof value.id !== "string" || value.id.length === 0) fail("id must be a non-empty string");
  const composition = validateComposition(value.composition);
  const props = validateProps(value.props);
  const frames = validateFrames(value.frames, composition);
  return { schemaVersion: 1, id: value.id, composition, props, frames };
}

/**
 * Builds a timestamp-free manifest. Frames are sorted by index, duplicates and
 * out-of-range indexes are rejected, and the id is sha256 of the canonical JSON
 * of composition + props + frames.
 */
export function createFrameManifest(input: {
  composition: CompositionSpec;
  frames: FrameSpec[];
  props?: JsonObject;
}): FrameManifest {
  if (!isRecord(input)) fail("createFrameManifest expects an input object");
  const composition = validateComposition(input.composition);
  const props = validateProps(input.props);
  const frames = validateFrames(input.frames, composition);
  const id = sha256Hex(stableStringify({ composition, props, frames }));
  return { schemaVersion: 1, id, composition, props, frames };
}

/** Stable, compact JSON plus a single trailing newline. */
export function serializeManifest(manifest: FrameManifest): string {
  return `${stableStringify(validateManifest(manifest))}\n`;
}

/** Parses and validates a serialized manifest; extra keys are dropped. */
export function parseManifest(text: string): FrameManifest {
  if (typeof text !== "string") fail("parseManifest expects a string");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    fail(`invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  return validateManifest(parsed);
}
