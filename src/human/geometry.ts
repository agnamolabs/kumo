import type { Rng } from "./rng.ts";

/**
 * Movement geometry adapted from ghost-cursor (Xetera/ghost-cursor, MIT):
 * one-sided cubic-Bezier anchors, Fitts-law sample counts, disk-sampled
 * overshoot, non-central target points and wheel stepping. Every algorithm is
 * reimplemented locally with an injected Rng; no runtime dependency and no
 * evasion or anonymity claim. Profiles change input shape and timing only.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const MIN_STEPS = 25;
/** Safety ceiling aligned with the trace cap; prevents runaway path buffers. */
export const MAX_STEPS = 512;

const LUT_SEGMENTS = 200;
const DEFAULT_WHEEL_SPEED = 90;
const TARGET_WIDTH = 100;
const DEFAULT_OVERSHOOT_RADIUS = 120;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function lengthBetween(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function nonNegative(p: Point): Point {
  return { x: Math.max(0, p.x), y: Math.max(0, p.y) };
}

/** Fitts's law: 2 * log2(distance / width + 1). */
export function fitts(distance: number, width: number): number {
  const d = Math.max(0, distance);
  const w = width > 0 ? width : 1;
  return 2 * Math.log2(d / w + 1);
}

/**
 * One-sided Bezier anchors: both anchors are offset to the same random side of
 * the start-to-finish line so the curve does not form an implausible S-shape.
 * The spread is clamped to 2..200 (an override is clamped the same way) and the
 * returned pair is sorted by x.
 */
export function bezierAnchors(
  start: Point,
  finish: Point,
  rng: Rng,
  spreadOverride?: number,
): [Point, Point] {
  const spread = clamp(
    spreadOverride === undefined ? lengthBetween(start, finish) : spreadOverride,
    2,
    200,
  );
  const side = rng.next() < 0.5 ? -1 : 1;
  const dx = finish.x - start.x;
  const dy = finish.y - start.y;
  const magnitude = Math.hypot(dx, dy) || 1;
  const normal = { x: -dy / magnitude, y: dx / magnitude };

  const anchor = (): Point => {
    const t = rng.next();
    const midpoint = { x: start.x + dx * t, y: start.y + dy * t };
    const offset = spread * side * rng.next();
    return {
      x: midpoint.x + normal.x * offset,
      y: midpoint.y + normal.y * offset,
    };
  };

  const first = anchor();
  const second = anchor();
  return first.x <= second.x ? [first, second] : [second, first];
}

interface CurveLut {
  points: Point[];
  cumulative: number[];
  length: number;
}

function cubicAt(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const mt = 1 - t;
  const w0 = mt * mt * mt;
  const w1 = 3 * mt * mt * t;
  const w2 = 3 * mt * t * t;
  const w3 = t * t * t;
  return {
    x: w0 * p0.x + w1 * p1.x + w2 * p2.x + w3 * p3.x,
    y: w0 * p0.y + w1 * p1.y + w2 * p2.y + w3 * p3.y,
  };
}

function buildLut(start: Point, a1: Point, a2: Point, finish: Point): CurveLut {
  const points: Point[] = [];
  const cumulative: number[] = [0];
  let length = 0;
  let previous = start;

  for (let i = 0; i <= LUT_SEGMENTS; i += 1) {
    const point = cubicAt(start, a1, a2, finish, i / LUT_SEGMENTS);
    if (i > 0) {
      length += lengthBetween(previous, point);
      cumulative.push(length);
    }
    points.push(point);
    previous = point;
  }

  return { points, cumulative, length };
}

/** Fitts-derived sample count with MIN_STEPS as a floor and 512 as a ceiling. */
export function stepCount(pathLength: number, rng: Rng, moveSpeed?: number): number {
  const length = Math.max(0, pathLength) * 0.8;
  const f = fitts(length, TARGET_WIDTH);
  const speed = moveSpeed === undefined ? rng.range(0, 1) : 25 / moveSpeed;
  const raw = Math.ceil((Math.log2(f + 1) + speed * MIN_STEPS) * 3);
  if (!Number.isFinite(raw)) return MIN_STEPS;
  return clamp(Math.max(MIN_STEPS, raw), MIN_STEPS, MAX_STEPS);
}

function sampleLut(lut: CurveLut, count: number): Point[] {
  const fallback = lut.points[lut.points.length - 1] ?? { x: 0, y: 0 };
  if (count <= 1 || lut.length <= 0) return [nonNegative(fallback)];

  const sampled: Point[] = [];
  let segment = 0;
  for (let i = 0; i < count; i += 1) {
    const target = (lut.length * i) / (count - 1);
    while (
      segment < lut.cumulative.length - 2 &&
      (lut.cumulative[segment + 1] as number) < target
    ) {
      segment += 1;
    }
    const startLength = lut.cumulative[segment] as number;
    const endLength = lut.cumulative[segment + 1] as number;
    const span = endLength - startLength;
    const t = span > 0 ? clamp((target - startLength) / span, 0, 1) : 0;
    const a = lut.points[segment] as Point;
    const b = lut.points[segment + 1] as Point;
    sampled.push(nonNegative({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }));
  }
  return sampled;
}

/** Cubic Bezier path sampled evenly by arc length through a fixed-size LUT. */
export function bezierPath(
  start: Point,
  finish: Point,
  rng: Rng,
  spreadOverride?: number,
): Point[] {
  const [a1, a2] = bezierAnchors(start, finish, rng, spreadOverride);
  const lut = buildLut(start, a1, a2, finish);
  return sampleLut(lut, stepCount(lut.length, rng));
}

/** Uniform disk sampling: radius * sqrt(rand) at a uniform angle. */
export function overshoot(target: Point, rng: Rng, radius = DEFAULT_OVERSHOOT_RADIUS): Point {
  const angle = rng.range(0, Math.PI * 2);
  const distance = Math.max(0, radius) * Math.sqrt(rng.next());
  return nonNegative({
    x: target.x + Math.cos(angle) * distance,
    y: target.y + Math.sin(angle) * distance,
  });
}

/**
 * Sample a target inside a box, avoiding a hard-coded center aim. A padding of
 * 0 allows the whole box; 100 forces the center. Interpolated values stay
 * inside the padded region.
 */
export function getRandomBoxPoint(box: Box, rng: Rng, paddingPercentage = 0): Point {
  const padding = clamp(paddingPercentage, 0, 100) / 100;
  const width = Math.max(0, box.width);
  const height = Math.max(0, box.height);
  const padW = width * padding;
  const padH = height * padding;
  return {
    x: box.x + padW / 2 + rng.range(0, Math.max(0, width - padW)),
    y: box.y + padH / 2 + rng.range(0, Math.max(0, height - padH)),
  };
}

/**
 * Wheel event positions for a scroll. Speed is clamped to 1..100; at 100 the
 * whole delta is emitted as a single event. The larger axis drives the step
 * size and the smaller axis is distributed proportionally, with the final
 * point landing on from + delta.
 */
export function wheelSteps(from: Point, delta: Point, speed: number): Point[] {
  const major = Math.abs(delta.x) >= Math.abs(delta.y) ? "x" : "y";
  const majorTotal = delta[major];
  const magnitude = Math.abs(majorTotal);
  if (magnitude === 0) return [{ x: from.x, y: from.y }];

  const clampedSpeed = clamp(
    Number.isFinite(speed) ? speed : DEFAULT_WHEEL_SPEED,
    1,
    100,
  );
  let stepSize: number;
  if (clampedSpeed < 90) {
    stepSize = clampedSpeed;
  } else {
    const t = (clampedSpeed - 90) / 10;
    stepSize = clampedSpeed + (magnitude - clampedSpeed) * t;
  }

  const steps = clamp(Math.ceil(magnitude / Math.max(1e-9, stepSize)), 1, MAX_STEPS);
  const points: Point[] = [];
  for (let i = 1; i <= steps; i += 1) {
    const travelled = Math.sign(majorTotal) * Math.min(magnitude, i * stepSize);
    const fraction = travelled / majorTotal;
    points.push({
      x: from.x + delta.x * fraction,
      y: from.y + delta.y * fraction,
    });
  }
  points[points.length - 1] = { x: from.x + delta.x, y: from.y + delta.y };
  return points;
}
