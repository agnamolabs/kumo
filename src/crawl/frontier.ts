/**
 * Deterministic breadth-first crawl frontier with canonical deduplication,
 * depth bounds, robots enforcement and craw-style local-only URLs.
 */

import { canonicalizeUrl, dedupeKeyForUrl, isLocalFixtureUrl } from "./canonical.ts";
import { parseFeed, parseSitemap } from "./discovery.ts";
import { isRobotsAllowed, type RobotsTxt } from "./robots.ts";

export { canonicalizeUrl } from "./canonical.ts";

export interface FrontierOptions {
  startUrls: readonly string[];
  maxPages?: number;
  maxDepth?: number;
  robots?: RobotsTxt;
  /** Defaults to true: only localhost/127.0.0.1 http(s) URLs are admitted. */
  localOnly?: boolean;
}

export interface FrontierItem {
  url: string;
  depth: number;
}

export class Frontier {
  private readonly queue: FrontierItem[] = [];
  private readonly seen = new Set<string>();
  private readonly visitedUrls: string[] = [];
  private readonly maxPages: number;
  private readonly maxDepth: number;
  private readonly robots: RobotsTxt | undefined;
  private readonly localOnly: boolean;

  constructor(options: FrontierOptions) {
    this.maxPages = options.maxPages ?? 20;
    this.maxDepth = options.maxDepth ?? 3;
    this.robots = options.robots;
    this.localOnly = options.localOnly ?? true;
    for (const startUrl of options.startUrls) this.add(startUrl, 0);
  }

  /** Enqueue a canonicalized URL. Returns false when the URL is rejected. */
  add(url: string, depth = 0): boolean {
    if (!Number.isInteger(depth) || depth < 0 || depth > this.maxDepth) return false;
    if (this.seen.size >= this.maxPages) return false;

    let canonical: string;
    try {
      canonical = canonicalizeUrl(url);
    } catch {
      return false;
    }
    const parsed = new URL(canonical);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (this.localOnly && !isLocalFixtureUrl(canonical)) return false;
    if (this.robots !== undefined && !isRobotsAllowed(this.robots, canonical)) return false;

    const key = dedupeKeyForUrl(canonical);
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    this.queue.push({ url: canonical, depth });
    return true;
  }

  /** Smallest depth first, then lexicographically smallest URL. */
  next(): FrontierItem | null {
    if (this.queue.length === 0) return null;
    let best = 0;
    for (let index = 1; index < this.queue.length; index += 1) {
      const candidate = this.queue[index]!;
      const current = this.queue[best]!;
      if (candidate.depth < current.depth || (candidate.depth === current.depth && candidate.url < current.url)) {
        best = index;
      }
    }
    const item = this.queue.splice(best, 1)[0];
    if (item === undefined) return null;
    this.visitedUrls.push(item.url);
    return { url: item.url, depth: item.depth };
  }

  pending(): number {
    return this.queue.length;
  }

  visited(): readonly string[] {
    return [...this.visitedUrls].sort();
  }

  seedsFromSitemap(xml: string): void {
    for (const url of parseSitemap(xml)) this.add(url, 0);
  }

  seedsFromFeed(items: readonly { link: string }[]): void {
    for (const item of items) {
      if (item.link !== "") this.add(item.link, 0);
    }
  }
}
