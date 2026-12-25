/**
 * Deterministic seeded RNG used by all Kumo input profiles.
 *
 * Local reimplementation of the mulberry32 generator combined with an FNV-1a
 * string hash so both string and numeric seeds map to a stable 32-bit state.
 * No Math.random, Date.now or wall-clock entropy: the same seed always yields
 * the same stream, and fork() derives an independent, reproducible substream.
 */

export interface Rng {
  /** Next value in [0, 1). */
  next(): number;
  /** Uniform integer in [min, max], inclusive. */
  int(min: number, max: number): number;
  /** Uniform element of a non-empty readonly list. */
  pick<T>(items: readonly T[]): T;
  /** Uniform float in [min, max]. */
  range(min: number, max: number): number;
  /** Deterministic child stream derived from the current state and a label. */
  fork(label: string): Rng;
}

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
const MULBERRY_STEP = 0x6d2b79f5;
const TWO_POW_32 = 0x100000000;

function hashString(input: string): number {
  let hash = FNV_OFFSET;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, FNV_PRIME);
  }
  return hash >>> 0;
}

function hashSeed(seed: string | number): number {
  return hashString(String(seed));
}

class SeededRng implements Rng {
  private state: number;

  constructor(seed: string | number) {
    this.state = hashSeed(seed);
  }

  next(): number {
    this.state = (this.state + MULBERRY_STEP) >>> 0;
    let value = this.state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / TWO_POW_32;
  }

  int(min: number, max: number): number {
    const lo = Math.ceil(Math.min(min, max));
    const hi = Math.floor(Math.max(min, max));
    if (hi <= lo) return lo;
    return lo + Math.floor(this.next() * (hi - lo + 1));
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error("Rng.pick requires a non-empty array");
    return items[this.int(0, items.length - 1)] as T;
  }

  range(min: number, max: number): number {
    const lo = Math.min(min, max);
    const hi = Math.max(min, max);
    return lo + this.next() * (hi - lo);
  }

  fork(label: string): Rng {
    // Mixing the live state makes forks depend on draw history but never
    // mutates the parent stream, so replay stays reproducible.
    return new SeededRng((this.state ^ hashString(label)) >>> 0);
  }
}

export function createSeededRng(seed: string | number): Rng {
  return new SeededRng(seed);
}
