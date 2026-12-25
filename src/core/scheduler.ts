import type { ClockLike } from "./types.ts";

export interface ScheduledTask<T> {
  url: string;
  run: () => Promise<T>;
}

export interface ScheduledResult<T> {
  url: string;
  value?: T;
  error?: unknown;
}

/**
 * Bounded-concurrency scheduler with per-domain delay. All time comes from the
 * injected ClockLike, so a virtual clock makes pacing and Retry-After testable.
 */
export class Scheduler {
  private readonly clock: ClockLike;
  private readonly concurrency: number;
  private readonly delayMs: number;

  constructor(options: { clock: ClockLike; concurrency?: number; delayMs?: number }) {
    this.clock = options.clock;
    this.concurrency = options.concurrency ?? 2;
    this.delayMs = options.delayMs ?? 0;
  }

  async run<T>(tasks: readonly ScheduledTask<T>[]): Promise<Array<ScheduledResult<T>>> {
    const results: Array<ScheduledResult<T>> = new Array(tasks.length);
    const nextAllowed = new Map<string, number>();
    let cursor = 0;

    const worker = async (): Promise<void> => {
      while (cursor < tasks.length) {
        const index = cursor;
        cursor += 1;
        const task = tasks[index]!;
        if (this.delayMs > 0) {
          const host = new URL(task.url).host;
          const wait = Math.max(0, (nextAllowed.get(host) ?? this.clock.now()) - this.clock.now());
          if (wait > 0) await this.clock.sleep(wait);
          nextAllowed.set(host, this.clock.now() + this.delayMs);
        }
        try {
          results[index] = { url: task.url, value: await task.run() };
        } catch (error) {
          results[index] = { url: task.url, error };
        }
      }
    };

    await Promise.all(Array.from({ length: Math.max(1, Math.min(this.concurrency, tasks.length)) }, worker));
    return results;
  }
}
