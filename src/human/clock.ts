import type { ClockLike } from "../core/types.ts";

/**
 * Virtual clock for deterministic input traces. sleep() advances logical time
 * without waiting on a real timer; Kumo profiles use advance() directly so
 * their synchronous methods can stamp events monotonically.
 */
export class VirtualClock implements ClockLike {
  private current = 0;

  constructor(initial = 0) {
    this.current = initial;
  }

  now(): number {
    return this.current;
  }

  /** Advance logical time and return the new timestamp. */
  advance(ms: number): number {
    const delta = Number.isFinite(ms) ? Math.max(0, ms) : 0;
    this.current += delta;
    return this.current;
  }

  /** Virtual sleep: resolves immediately after moving logical time forward. */
  sleep(ms: number): Promise<void> {
    this.advance(ms);
    return Promise.resolve();
  }

  reset(t = 0): void {
    this.current = t;
  }
}
