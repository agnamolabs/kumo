import { describe, it, expect } from "bun:test";
import {
  createSeededRng,
  VirtualClock,
  fitts,
  stepCount,
  bezierAnchors,
  getRandomBoxPoint,
  wheelSteps,
  createPlainProfile,
  createGhostProfile,
  createHumanizeProfile,
  type TraceEvent,
} from "../src/human/index.ts";

/**
 * Determinism contract for Kumo input shaping. Ideas adapted from
 * ghost-cursor (Xetera/ghost-cursor, MIT) and playwright-humanize
 * (nicoandmee, MIT); no real timers, network or wall-clock entropy here.
 */

const TARGET = { x: 100, y: 100, width: 200, height: 80 };

describe("test.human.seed", () => {
  it("same seed and action sequence produce identical trace JSON and hash", () => {
    const run = (seed: string | number) => {
      const profile = createGhostProfile({
        seed,
        clock: new VirtualClock(),
        overshootThreshold: 400,
        hesitate: 4,
        scrollDelay: 5,
      });
      profile.move({ x: 10, y: 10 }, { x: 320, y: 210 });
      profile.click(TARGET);
      profile.scroll({ x: 320, y: 210 }, { x: 0, y: -130 });
      profile.type("seed");
      return profile.trace();
    };

    const first = run("repeatable");
    const second = run("repeatable");
    expect(first.toJson()).toEqual(second.toJson());
    expect(first.hash()).toBe(second.hash());

    const different = run("other-seed");
    expect(different.toJson()).not.toEqual(first.toJson());
    expect(different.hash()).not.toBe(first.hash());
  });

  it("seeded RNG streams, inclusive ints and forks are deterministic", () => {
    const a = createSeededRng("abc");
    const b = createSeededRng("abc");
    const stream = [a.next(), a.next(), a.next()];
    expect(stream).toEqual([b.next(), b.next(), b.next()]);
    for (const value of stream) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
    expect(createSeededRng("xyz").next()).not.toBe(stream[0]);

    const forkA = createSeededRng("abc").fork("branch");
    const forkB = createSeededRng("abc").fork("branch");
    expect(forkA.next()).toBe(forkB.next());
    expect(createSeededRng("abc").fork("other").next()).not.toBe(forkA.next());

    const ints = Array.from({ length: 200 }, () => a.int(3, 7));
    expect(Math.min(...ints)).toBeGreaterThanOrEqual(3);
    expect(Math.max(...ints)).toBeLessThanOrEqual(7);
    expect(a.pick(["only"])).toBe("only");
    const range = a.range(-2, 5);
    expect(range).toBeGreaterThanOrEqual(-2);
    expect(range).toBeLessThanOrEqual(5);
  });

  it("plain profile emits a deterministic, bounded trace", () => {
    const profile = createPlainProfile({ clock: new VirtualClock() });
    const events = profile.click(TARGET);
    expect(profile.name).toBe("plain");
    expect(events.some((event) => event.type === "move")).toBeTrue();
    expect(events.some((event) => event.detail === "mousePressed")).toBeTrue();
    expect(events.some((event) => event.detail === "mouseReleased")).toBeTrue();
    expect(profile.trace().events().length).toBeLessThanOrEqual(512);
  });
});

describe("test.human.ghost", () => {
  it("exposes deterministic Fitts, anchor and box-sampling primitives", () => {
    expect(fitts(100, 100)).toBe(2);
    const rng = createSeededRng("geometry");
    expect(stepCount(0, rng)).toBeGreaterThanOrEqual(25);
    const [first, second] = bezierAnchors({ x: 0, y: 0 }, { x: 300, y: 80 }, rng);
    expect(first.x).toBeLessThanOrEqual(second.x);
    const point = getRandomBoxPoint(TARGET, rng);
    expect(point.x).toBeGreaterThanOrEqual(TARGET.x);
    expect(point.x).toBeLessThanOrEqual(TARGET.x + TARGET.width);
    expect(point.y).toBeGreaterThanOrEqual(TARGET.y);
    expect(point.y).toBeLessThanOrEqual(TARGET.y + TARGET.height);
  });

  it("long moves are bounded, monotonic and include an overshoot correction", () => {
    const clock = new VirtualClock();
    const profile = createGhostProfile({
      seed: "ghost-move",
      clock,
      moveSpeed: 1,
      overshootThreshold: 500,
    });
    const events = profile.move({ x: 0, y: 0 }, { x: 900, y: 40 });

    expect(profile.name).toBe("ghost");
    expect(events.filter((event) => event.type === "move").length).toBeGreaterThanOrEqual(25);
    expect(profile.trace().events().length).toBeLessThanOrEqual(512);
    expect(events.some((event) => event.detail === "overshoot")).toBeTrue();
    expect(events[0]?.type).toBe("move");

    for (let i = 1; i < events.length; i += 1) {
      expect((events[i] as TraceEvent).at).toBeGreaterThanOrEqual((events[i - 1] as TraceEvent).at);
    }
    expect(clock.now()).toBeGreaterThan(0);
  });

  it("click orders moves, hesitate, press and release with explicit details", () => {
    const clock = new VirtualClock();
    const profile = createGhostProfile({
      seed: "ghost-click",
      clock,
      hesitate: 5,
      waitForClick: 3,
      moveDelay: 7,
      randomizeMoveDelay: true,
    });
    const events = profile.click(TARGET);
    const indexOf = (detail: string): number => events.findIndex((event) => event.detail === detail);
    const moveIndex = events.findIndex((event) => event.type === "move");

    expect(moveIndex).toBeGreaterThanOrEqual(0);
    expect(indexOf("hesitate")).toBeGreaterThan(moveIndex);
    expect(indexOf("mousePressed")).toBeGreaterThan(indexOf("hesitate"));
    expect(indexOf("mouseReleased")).toBeGreaterThan(indexOf("mousePressed"));
    expect(events[indexOf("mousePressed")]?.type).toBe("click");
    expect(events[indexOf("mouseReleased")]?.type).toBe("click");
    expect(events[indexOf("hesitate")]?.type).toBe("delay");
    expect(clock.now()).toBeGreaterThan(0);
  });

  it("wheelSteps clamps speed and emits one event at speed 100", () => {
    const from = { x: 0, y: 0 };
    const delta = { x: 0, y: 400 };
    expect(wheelSteps(from, delta, 100)).toHaveLength(1);
    expect(wheelSteps(from, delta, 250)).toHaveLength(1);
    const slow = wheelSteps(from, delta, 1);
    expect(slow.length).toBeGreaterThan(1);
    expect(wheelSteps(from, delta, 0)).toHaveLength(slow.length);
  });

  it("repeated moves never grow the trace beyond the 512-event cap", () => {
    const profile = createGhostProfile({ seed: "cap", clock: new VirtualClock() });
    for (let i = 0; i < 100; i += 1) {
      profile.move({ x: 0, y: 0 }, { x: 120 + i, y: 90 });
    }
    expect(profile.trace().events()).toHaveLength(512);
    expect(profile.trace().dropped).toBeGreaterThan(0);
  });
});

describe("test.human.humanize", () => {
  it("typing is bounded, jittered and deterministic with mistakes and space pauses", () => {
    const make = (seed: string) => createHumanizeProfile({
      seed,
      clock: new VirtualClock(),
      mistakes: { chance: 100, delay: { min: 1, max: 2 } },
      delays: { space: { chance: 100, min: 2, max: 4 } },
      keyJitter: { min: 5, max: 15 },
    });

    const profile = make("typing");
    const events = profile.type("hello world");
    expect(profile.name).toBe("humanize");
    expect(events.length).toBeGreaterThan(11);
    expect(events.length).toBeLessThanOrEqual(512);
    expect(profile.trace().events().length).toBeLessThanOrEqual(512);

    const keyEvents = events.filter((event) => event.type === "key");
    expect(keyEvents.length).toBeGreaterThan(0);
    for (const event of keyEvents.filter((item) => item.detail === "key")) {
      expect(event.delayMs as number).toBeGreaterThanOrEqual(5);
      expect(event.delayMs as number).toBeLessThanOrEqual(15);
    }
    expect(events.some((event) => event.detail === "mistake")).toBeTrue();
    expect(events.some((event) => event.detail === "correction")).toBeTrue();
    expect(events.some((event) => event.detail === "spacePause")).toBeTrue();

    const replay = make("typing");
    expect(replay.type("hello world")).toEqual(events);
    expect(replay.trace().hash()).toBe(profile.trace().hash());

    const different = createHumanizeProfile({
      seed: "other-typing",
      clock: new VirtualClock(),
      mistakes: { chance: 100, delay: { min: 1, max: 2 } },
    });
    expect(different.type("hello world")).not.toEqual(events);
  });
});
