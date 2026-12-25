/**
 * Pure Kumo frame renderer. The Remotion MODEL is reimplemented here as a
 * function of (frameIndex, manifest) only: no clock, no randomness, no I/O.
 * SVG bytes are deterministic, which makes frame hashes reproducible.
 */

import { sha256Hex } from "../core/hash.ts";
import type { FrameElement, FrameManifest } from "./manifest.ts";

export type RenderedFrame = {
  index: number;
  width: number;
  height: number;
  svg: string;
  hash: string;
};

/** Inclusive frame interval. */
export type FrameRange = { from: number; to: number };

export type FrameEncoder = (frames: RenderedFrame[]) => Uint8Array;

const ENCODERS = new Map<string, FrameEncoder>();

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function num(value: number): string {
  return String(value);
}

/** Pure RFC 4648 base64 encoder, so no Buffer/Node API is required at runtime. */
function base64Encode(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const group = (a << 16) | (b << 8) | c;
    out += BASE64_ALPHABET[(group >>> 18) & 63];
    out += BASE64_ALPHABET[(group >>> 12) & 63];
    out += i + 1 < bytes.length ? BASE64_ALPHABET[(group >>> 6) & 63] : "=";
    out += i + 2 < bytes.length ? BASE64_ALPHABET[group & 63] : "=";
  }
  return out;
}

function renderElement(element: FrameElement): string {
  // Attribute order is fixed: id, data-kind, x, y, width, height, opacity,
  // data-value, then the kind-specific attribute. No map iteration is involved.
  const attributes = [
    `id="${escapeXml(element.id)}"`,
    `data-kind="${element.kind}"`,
    `x="${num(element.x)}"`,
    `y="${num(element.y)}"`,
  ];
  if (element.width !== undefined) attributes.push(`width="${num(element.width)}"`);
  if (element.height !== undefined) attributes.push(`height="${num(element.height)}"`);
  if (element.opacity !== undefined) attributes.push(`opacity="${num(element.opacity)}"`);
  if (element.value !== undefined) attributes.push(`data-value="${escapeXml(element.value)}"`);
  const attr = attributes.join(" ");

  switch (element.kind) {
    case "text":
      return `<text ${attr}>${escapeXml(element.value ?? "")}</text>`;
    case "rect":
      return `<rect ${attr} />`;
    case "image":
      return `<image ${attr} href="${escapeXml(element.value ?? "")}" />`;
    case "trace":
      return `<path ${attr} d="${escapeXml(element.value ?? "")}" />`;
    default:
      return `<g ${attr} />`;
  }
}

function findFrame(manifest: FrameManifest, frameIndex: number) {
  if (!Number.isInteger(frameIndex)) {
    throw new Error(`Kumo renderer: frame index ${String(frameIndex)} must be an integer`);
  }
  if (frameIndex < 0 || frameIndex >= manifest.composition.durationInFrames) {
    throw new Error(
      `Kumo renderer: frame index ${frameIndex} is outside [0, ${manifest.composition.durationInFrames - 1}]`,
    );
  }
  const frame = manifest.frames.find((candidate) => candidate.index === frameIndex);
  if (!frame) throw new Error(`Kumo renderer: manifest has no frame ${frameIndex}`);
  return frame;
}

/** Renders one addressable frame. Identical inputs always produce identical bytes. */
export function renderFrame(manifest: FrameManifest, frameIndex: number): RenderedFrame {
  const frame = findFrame(manifest, frameIndex);
  const { width, height } = manifest.composition;
  const header =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${num(width)}" height="${num(height)}" ` +
    `viewBox="0 0 ${num(width)} ${num(height)}" data-frame="${num(frameIndex)}">`;
  const lines = [header, ...frame.elements.map((element) => `  ${renderElement(element)}`), "</svg>"];
  const svg = lines.join("\n");
  return { index: frameIndex, width, height, svg, hash: sha256Hex(svg) };
}

/** Renders an inclusive interval of frames in index order. */
export function renderFrameRange(manifest: FrameManifest, from: number, to: number): RenderedFrame[] {
  if (!Number.isInteger(from) || !Number.isInteger(to)) {
    throw new Error("Kumo renderer: range bounds must be integers");
  }
  if (from > to) throw new Error(`Kumo renderer: invalid range [${from}, ${to}]`);
  if (from < 0 || to >= manifest.composition.durationInFrames) {
    throw new Error(`Kumo renderer: range [${from}, ${to}] is outside the composition`);
  }
  return manifest.frames
    .filter((frame) => frame.index >= from && frame.index <= to)
    .map((frame) => renderFrame(manifest, frame.index));
}

function framesForRange(manifest: FrameManifest, range?: FrameRange): RenderedFrame[] {
  if (range === undefined) {
    return renderFrameRange(manifest, 0, manifest.composition.durationInFrames - 1);
  }
  return renderFrameRange(manifest, range.from, range.to);
}

/** Exports frames as deterministic SVG data URLs (image-sequence path). */
export function exportImageSequence(
  manifest: FrameManifest,
  range?: FrameRange,
): Array<{ index: number; dataUrl: string; hash: string }> {
  return framesForRange(manifest, range).map((frame) => ({
    index: frame.index,
    dataUrl: `data:image/svg+xml;base64,${base64Encode(new TextEncoder().encode(frame.svg))}`,
    hash: frame.hash,
  }));
}

/** Registers a named encoder. The encoder receives frames in index order. */
export function createEncoder(name: string, encode: FrameEncoder): FrameEncoder {
  if (typeof name !== "string" || name.length === 0) {
    throw new Error("Kumo renderer: encoder name must be a non-empty string");
  }
  if (typeof encode !== "function") throw new Error("Kumo renderer: encoder must be a function");
  ENCODERS.set(name, encode);
  return encode;
}

/** Renders a range and feeds it to a previously registered encoder. */
export function encodeSequence(manifest: FrameManifest, encoderName: string, range?: FrameRange): Uint8Array {
  const encoder = ENCODERS.get(encoderName);
  if (!encoder) throw new Error(`Kumo renderer: unknown encoder "${encoderName}"`);
  return encoder(framesForRange(manifest, range));
}
