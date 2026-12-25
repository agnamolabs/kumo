import type { JsonValue } from "../core/types.ts";
import type { VirtualClock } from "./clock.ts";
import { getRandomBoxPoint, overshoot, bezierPath, wheelSteps } from "./geometry.ts";
import type { Box, Point } from "./geometry.ts";
import { createSeededRng } from "./rng.ts";
import type { Rng } from "./rng.ts";
import { BoundedTrace } from "./trace.ts";
import type { TraceEvent } from "./trace.ts";

/**
 * Profile ideas adapted from two MIT-licensed projects and reimplemented here:
 * - ghost-cursor (Xetera/ghost-cursor): Bezier paths, Fitts step counts,
 *   overshoot/correction, non-central box targets, wheel stepping and the
 *   hesitate -> pressed -> hold -> released -> moveDelay click choreography.
 * - playwright-humanize (nicoandmee): per-key jitter, mistake injection and
 *   space pauses. Upstream implementation details were unavailable, so typo
 *   generation and correction are Kumo-authored.
 *
 * Profiles affect input geometry and timing only. They never touch locator
 * resolution, actionability, artifacts or interception, and make no evasion
 * or anonymity claim.
 */

export type ProfileName = "plain" | "ghost" | "humanize";

export interface InputProfile {
  readonly name: ProfileName;
  move(from: Point, to: Point): TraceEvent[];
  click(box: Box): TraceEvent[];
  scroll(from: Point, delta: Point): TraceEvent[];
  type(text: string): TraceEvent[];
  trace(): BoundedTrace;
}

export interface GhostProfileConfig {
  seed: string | number;
  clock: VirtualClock;
  moveSpeed?: number;
  overshootThreshold?: number;
  moveDelay?: number;
  randomizeMoveDelay?: boolean;
  hesitate?: number;
  waitForClick?: number;
  scrollSpeed?: number;
  scrollDelay?: number;
}

export interface MistakeConfig {
  /** Fraction in 0..1, or a percentage above 1 (e.g. 8 means 8%). */
  chance?: number;
  delay?: { min: number; max: number };
}

export interface SpaceDelayConfig {
  /** Fraction in 0..1, or a percentage above 1 (e.g. 70 means 70%). */
  chance: number;
  min: number;
  max: number;
}

export interface HumanizeProfileConfig {
  seed: string | number;
  clock: VirtualClock;
  mistakes?: MistakeConfig;
  delays?: { space?: SpaceDelayConfig };
  keyJitter?: { min: number; max: number };
}

export interface PlainProfileConfig {
  clock: VirtualClock;
}

interface DelayRange {
  min: number;
  max: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function orderedRange(value: DelayRange): DelayRange {
  return { min: Math.min(value.min, value.max), max: Math.max(value.min, value.max) };
}

function normalizeChance(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value > 1 ? clamp(value / 100, 0, 1) : clamp(value, 0, 1);
}

const TYPO_ALPHABET = "qwertyuiopasdfghjklzxcvbnm";

function pickTypo(char: string, rng: Rng): string {
  const intended = char.toLowerCase();
  for (let attempt = 0; attempt < TYPO_ALPHABET.length; attempt += 1) {
    const candidate = TYPO_ALPHABET[rng.int(0, TYPO_ALPHABET.length - 1)] ?? "x";
    if (candidate !== intended) return candidate;
  }
  return intended === "x" ? "q" : "x";
}

abstract class BaseProfile implements InputProfile {
  abstract readonly name: ProfileName;

  protected readonly clock: VirtualClock;
  protected readonly boundedTrace = new BoundedTrace();
  protected cursor: Point = { x: 0, y: 0 };

  protected constructor(clock: VirtualClock) {
    this.clock = clock;
  }

  protected record(
    type: TraceEvent["type"],
    detail: string,
    extra: Record<string, JsonValue> = {},
  ): TraceEvent {
    const event: TraceEvent = { type, detail, at: this.clock.now(), ...extra };
    this.boundedTrace.push(event);
    return event;
  }

  protected tick(ms: number): void {
    this.clock.advance(ms);
  }

  protected moveToPoint(target: Point): TraceEvent {
    const event = this.record("move", "move", { x: target.x, y: target.y });
    this.cursor = target;
    this.tick(1);
    return event;
  }

  abstract move(from: Point, to: Point): TraceEvent[];
  abstract click(box: Box): TraceEvent[];
  abstract scroll(from: Point, delta: Point): TraceEvent[];
  abstract type(text: string): TraceEvent[];

  trace(): BoundedTrace {
    return this.boundedTrace;
  }
}

/** Baseline input: direct coordinates, no shaping. */
class PlainProfile extends BaseProfile {
  readonly name = "plain" as const;

  constructor(config: PlainProfileConfig) {
    super(config.clock);
  }

  move(_from: Point, to: Point): TraceEvent[] {
    return [this.moveToPoint(to)];
  }

  click(box: Box): TraceEvent[] {
    const target = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const events = this.move(this.cursor, target);
    events.push(this.record("click", "mousePressed", {
      x: target.x, y: target.y, button: "left", clickCount: 1,
    }));
    this.tick(1);
    events.push(this.record("click", "mouseReleased", {
      x: target.x, y: target.y, button: "left", clickCount: 1,
    }));
    this.tick(1);
    return events;
  }

  scroll(from: Point, delta: Point): TraceEvent[] {
    const event = this.record("scroll", "wheel", {
      x: from.x, y: from.y, deltaX: delta.x, deltaY: delta.y,
    });
    this.cursor = { x: from.x + delta.x, y: from.y + delta.y };
    this.tick(1);
    return [event];
  }

  type(text: string): TraceEvent[] {
    const events: TraceEvent[] = [];
    for (const char of text) {
      events.push(this.record("key", "key", { char, delayMs: 0 }));
      this.tick(1);
    }
    return events;
  }
}

/** Movement-focused profile: ghost-cursor geometry and click/scroll timing. */
class GhostProfile extends BaseProfile {
  readonly name = "ghost" as const;

  private readonly rng: Rng;
  private readonly moveSpeed?: number;
  private readonly overshootThreshold: number;
  private readonly moveDelay: number;
  private readonly randomizeMoveDelay: boolean;
  private readonly hesitate: number;
  private readonly waitForClick: number;
  private readonly scrollSpeed: number;
  private readonly scrollDelay: number;

  constructor(config: GhostProfileConfig) {
    super(config.clock);
    this.rng = createSeededRng(config.seed);
    this.moveSpeed = config.moveSpeed;
    this.overshootThreshold = config.overshootThreshold ?? 500;
    this.moveDelay = config.moveDelay ?? 2000;
    this.randomizeMoveDelay = config.randomizeMoveDelay ?? false;
    this.hesitate = config.hesitate ?? 0;
    this.waitForClick = config.waitForClick ?? 0;
    this.scrollSpeed = config.scrollSpeed ?? 90;
    this.scrollDelay = config.scrollDelay ?? 200;
  }

  move(from: Point, to: Point): TraceEvent[] {
    this.cursor = from;
    const events: TraceEvent[] = [];

    const emitPath = (end: Point, spreadOverride?: number): void => {
      const points = bezierPath(this.cursor, end, this.rng, spreadOverride);
      let previous = this.cursor;
      for (const point of points) {
        events.push(this.record("move", "move", { x: point.x, y: point.y }));
        const stepDelay = Math.max(1, Math.round(lengthBetween(previous, point)));
        this.tick(stepDelay);
        previous = point;
      }
      this.cursor = end;
    };

    if (lengthBetween(from, to) > this.overshootThreshold) {
      const over = overshoot(to, this.rng, 120);
      events.push(this.record("move", "overshoot", { x: over.x, y: over.y, radius: 120 }));
      this.tick(1);
      emitPath(over);
      emitPath(to, 10); // settling move with a tight spread
    } else {
      emitPath(to);
    }

    this.cursor = to;
    return events;
  }

  click(box: Box): TraceEvent[] {
    const target = getRandomBoxPoint(box, this.rng);
    const events = this.move(this.cursor, target);

    events.push(this.record("delay", "hesitate", { ms: this.hesitate }));
    this.tick(this.hesitate);
    events.push(this.record("click", "mousePressed", {
      x: target.x, y: target.y, button: "left", clickCount: 1,
    }));
    this.tick(1);
    events.push(this.record("delay", "waitForClick", { ms: this.waitForClick }));
    this.tick(this.waitForClick);
    events.push(this.record("click", "mouseReleased", {
      x: target.x, y: target.y, button: "left", clickCount: 1,
    }));
    this.tick(1);
    const delay = this.randomizeMoveDelay ? this.moveDelay * this.rng.next() : this.moveDelay;
    events.push(this.record("delay", "moveDelay", { ms: delay }));
    this.tick(delay);
    return events;
  }

  scroll(from: Point, delta: Point): TraceEvent[] {
    this.cursor = from;
    const points = wheelSteps(from, delta, this.scrollSpeed);
    const events: TraceEvent[] = [];
    const perStepX = delta.x / points.length;
    const perStepY = delta.y / points.length;
    for (const point of points) {
      events.push(this.record("scroll", "wheel", {
        x: point.x, y: point.y, deltaX: perStepX, deltaY: perStepY,
      }));
      this.tick(1);
    }
    this.cursor = points[points.length - 1] ?? from;
    events.push(this.record("delay", "scrollDelay", { ms: this.scrollDelay }));
    this.tick(this.scrollDelay);
    return events;
  }

  type(text: string): TraceEvent[] {
    const events: TraceEvent[] = [];
    for (const char of text) {
      events.push(this.record("key", "key", { char, delayMs: 10 }));
      this.tick(10);
    }
    return events;
  }
}

/** Typing-focused profile: playwright-humanize timing ideas. */
class HumanizeProfile extends BaseProfile {
  readonly name = "humanize" as const;

  private readonly rng: Rng;
  private readonly mistakeChance: number;
  private readonly mistakeDelay: DelayRange;
  private readonly spaceChance: number;
  private readonly spaceDelay: DelayRange;
  private readonly keyJitter: DelayRange;

  constructor(config: HumanizeProfileConfig) {
    super(config.clock);
    this.rng = createSeededRng(config.seed);
    const mistakes = config.mistakes;
    this.mistakeChance = normalizeChance(mistakes?.chance ?? 0);
    this.mistakeDelay = orderedRange(mistakes?.delay ?? { min: 50, max: 500 });
    const space = config.delays?.space;
    this.spaceChance = normalizeChance(space?.chance ?? 0);
    this.spaceDelay = orderedRange({ min: space?.min ?? 10, max: space?.max ?? 50 });
    this.keyJitter = orderedRange(config.keyJitter ?? { min: 10, max: 60 });
  }

  private delayFor(range: DelayRange): number {
    return this.rng.range(range.min, range.max);
  }

  move(_from: Point, to: Point): TraceEvent[] {
    return [this.moveToPoint(to)];
  }

  click(box: Box): TraceEvent[] {
    const target = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const events = this.move(this.cursor, target);
    events.push(this.record("click", "mousePressed", {
      x: target.x, y: target.y, button: "left", clickCount: 1,
    }));
    this.tick(1);
    events.push(this.record("click", "mouseReleased", {
      x: target.x, y: target.y, button: "left", clickCount: 1,
    }));
    this.tick(1);
    return events;
  }

  scroll(from: Point, delta: Point): TraceEvent[] {
    const event = this.record("scroll", "wheel", {
      x: from.x, y: from.y, deltaX: delta.x, deltaY: delta.y,
    });
    this.cursor = { x: from.x + delta.x, y: from.y + delta.y };
    this.tick(1);
    return [event];
  }

  type(text: string): TraceEvent[] {
    const events: TraceEvent[] = [];
    for (const char of text) {
      const jitter = this.delayFor(this.keyJitter);
      events.push(this.record("key", "key", { char, delayMs: jitter }));
      this.tick(jitter);

      if (this.rng.next() < this.mistakeChance) {
        const wrong = pickTypo(char, this.rng);
        const correctionDelay = this.delayFor(this.mistakeDelay);
        events.push(this.record("key", "mistake", {
          char: wrong, intended: char, delayMs: correctionDelay,
        }));
        this.tick(correctionDelay);
        events.push(this.record("key", "correction", { char: "\u0008", intended: char }));
        this.tick(1);
      }

      if (char === " " && this.rng.next() < this.spaceChance) {
        const pause = this.delayFor(this.spaceDelay);
        events.push(this.record("delay", "spacePause", { delayMs: pause }));
        this.tick(pause);
      }
    }
    return events;
  }
}

function lengthBetween(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function createPlainProfile(config: PlainProfileConfig): InputProfile {
  return new PlainProfile(config);
}

export function createGhostProfile(config: GhostProfileConfig): InputProfile {
  return new GhostProfile(config);
}

export function createHumanizeProfile(config: HumanizeProfileConfig): InputProfile {
  return new HumanizeProfile(config);
}
