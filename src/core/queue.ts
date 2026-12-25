import { canonicalUrlForPageId } from "./hash.ts";

export interface QueueItem {
  url: string;
  depth: number;
}

export interface QueueCheckpoint {
  seen: string[];
  pending: QueueItem[];
}

/**
 * Durable, deduplicating request queue. Order is breadth-first then lexicographic
 * so checkpointing and replay never depend on insertion order or wall clock.
 */
export class RequestQueue {
  private readonly seen = new Set<string>();
  private readonly pending: QueueItem[] = [];
  private readonly maxPages: number;

  constructor(options: { maxPages?: number } = {}) {
    this.maxPages = options.maxPages ?? 20;
  }

  add(url: string, depth = 0): boolean {
    let canonical: string;
    try {
      canonical = canonicalUrlForPageId(url);
    } catch {
      return false;
    }
    const parsed = new URL(canonical);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (this.seen.has(canonical) || this.seen.size >= this.maxPages) return false;
    this.seen.add(canonical);
    this.pending.push({ url: canonical, depth });
    this.sort();
    return true;
  }

  has(url: string): boolean {
    try {
      return this.seen.has(canonicalUrlForPageId(url));
    } catch {
      return false;
    }
  }

  next(): QueueItem | null {
    const item = this.pending.shift();
    return item ?? null;
  }

  size(): number {
    return this.pending.length;
  }

  visited(): readonly string[] {
    return [...this.seen].sort();
  }

  toCheckpoint(): QueueCheckpoint {
    return {
      seen: [...this.seen].sort(),
      pending: this.pending.map((item) => ({ ...item })),
    };
  }

  static fromCheckpoint(checkpoint: QueueCheckpoint, maxPages = 20): RequestQueue {
    const queue = new RequestQueue({ maxPages });
    for (const url of checkpoint.seen) queue.seen.add(url);
    queue.pending.push(...checkpoint.pending.map((item) => ({ ...item })));
    queue.sort();
    return queue;
  }

  private sort(): void {
    this.pending.sort((a, b) => a.depth - b.depth || (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
  }
}
