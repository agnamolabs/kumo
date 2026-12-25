/**
 * Deterministic crawl engine.
 *
 * Queueing, robots, per-domain pacing and Retry-After handling reimplement the
 * behavior documented for Crawlee's RequestQueue/autoscaled pool and Scrapling's
 * SitemapSpider (Apache-2.0 / BSD-3-Clause), plus craw's direct route (MIT).
 * Extraction is injected: the crawl layer never imports the extract module.
 * All timing goes through the injected clock; no Date.now or Math.random.
 */

import type {
  ClockLike,
  FetchLike,
  HttpResponseLike,
  PageRecord,
  ScrapeError,
  ScrapeErrorClass,
} from "../core/types.ts";
import { SCRAPE_LIMITS } from "../core/types.ts";
import { dedupeKeyForUrl, isLocalFixtureUrl } from "./canonical.ts";
import { extractLinks, parseFeed, type FeedItem } from "./discovery.ts";
import { Frontier } from "./frontier.ts";
import { parseRobotsTxt, robotsUrlFor, type RobotsTxt } from "./robots.ts";

const USER_AGENT = "kumo/0.1.0 (+local-fixture)";
const MAX_RETRIES = 2;

export interface CrawlResult {
  records: PageRecord[];
  errors: ScrapeError[];
  visited: string[];
}

export interface ExtractInput {
  url: string;
  html: string;
  now: string;
}

export type ExtractFn = (input: ExtractInput) => { record: PageRecord; provenance: string[] };

export interface RunCrawlOptions {
  startUrls: readonly string[];
  fetch: FetchLike;
  clock: ClockLike;
  now: string;
  extract: ExtractFn;
  depth?: number;
  delayMs?: number;
  maxPages?: number;
  maxRecords?: number;
  robots?: RobotsTxt;
}

type FetchTextResult = { response: HttpResponseLike; body: string };

type PageOutcome =
  | { kind: "ok"; body: string }
  | { kind: "error"; errorClass: ScrapeErrorClass; message: string; status?: number };

function mergeRobots(left: RobotsTxt | undefined, right: RobotsTxt): RobotsTxt {
  const merged: RobotsTxt = {
    allow: [...(left?.allow ?? [])],
    disallow: [...(left?.disallow ?? [])],
    sitemaps: [...(left?.sitemaps ?? [])],
  };
  for (const key of ["allow", "disallow", "sitemaps"] as const) {
    for (const value of right[key]) {
      if (!merged[key].includes(value)) merged[key].push(value);
    }
  }
  const delay = left?.crawlDelayMs ?? right.crawlDelayMs;
  if (delay !== undefined) merged.crawlDelayMs = delay;
  return merged;
}

function retryAfterMsFrom(response: HttpResponseLike): number {
  const raw = response.headers.get("retry-after");
  if (raw === null) return 0;
  const seconds = Number(raw.trim());
  return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1000) : 0;
}

/** One fixture crawl. Deterministic for identical options and inputs. */
export async function runCrawl(options: RunCrawlOptions): Promise<CrawlResult> {
  const maxPages = options.maxPages ?? SCRAPE_LIMITS.maxPages;
  const maxRecords = options.maxRecords ?? SCRAPE_LIMITS.maxRecords;
  const maxDepth = options.depth ?? 3;
  const delayMs = Math.max(0, Math.floor(options.delayMs ?? 0));
  const result: CrawlResult = { records: [], errors: [], visited: [] };
  const fetchedKeys = new Set<string>();
  const pacedOrigins = new Set<string>();

  const rawFetch = async (url: string): Promise<HttpResponseLike> =>
    options.fetch(url, { headers: { "user-agent": USER_AGENT } });

  /** One-shot text request used for robots/sitemap/feed discovery only. */
  async function fetchTextOnce(url: string): Promise<FetchTextResult | null> {
    const key = dedupeKeyForUrl(url);
    if (fetchedKeys.has(key)) return null;
    fetchedKeys.add(key);
    try {
      const response = await rawFetch(url);
      return { response, body: await response.text() };
    } catch {
      return null;
    }
  }

  const origins: string[] = [];
  for (const rawUrl of options.startUrls) {
    try {
      const parsed = new URL(rawUrl);
      if ((parsed.protocol === "http:" || parsed.protocol === "https:") && isLocalFixtureUrl(parsed.href)) {
        if (!origins.includes(parsed.origin)) origins.push(parsed.origin);
      }
    } catch {
      // Invalid seeds are rejected by the frontier below.
    }
  }
  origins.sort();

  let effectiveRobots = options.robots;
  const sitemapXmls: string[] = [];
  const feedItems: FeedItem[] = [];

  // Discovery probes happen once per origin, before any frontier page fetch.
  for (const origin of origins) {
    const robotsProbe = await fetchTextOnce(robotsUrlFor(origin));
    const parsedRobots = parseRobotsTxt(robotsProbe?.body ?? "");
    effectiveRobots = mergeRobots(effectiveRobots, parsedRobots);

    for (const candidate of parsedRobots.sitemaps) {
      if (!isLocalFixtureUrl(candidate)) continue;
      try {
        if (new URL(candidate).origin !== origin) continue;
      } catch {
        continue;
      }
      const probe = await fetchTextOnce(candidate);
      if (probe?.response.status === 200) sitemapXmls.push(probe.body);
    }

    const sitemapProbe = await fetchTextOnce(new URL("/sitemap.xml", origin).href);
    if (sitemapProbe?.response.status === 200) sitemapXmls.push(sitemapProbe.body);
    const feedProbe = await fetchTextOnce(new URL("/feed.xml", origin).href);
    if (feedProbe?.response.status === 200) feedItems.push(...parseFeed(feedProbe.body));
  }

  const frontier = new Frontier({
    startUrls: options.startUrls,
    maxPages,
    maxDepth,
    robots: effectiveRobots,
  });
  for (const xml of sitemapXmls) frontier.seedsFromSitemap(xml);
  frontier.seedsFromFeed(feedItems);

  function pushError(url: string, errorClass: ScrapeErrorClass, message: string, status?: number): void {
    const error: ScrapeError = {
      url,
      class: errorClass,
      message,
      nextAction: errorClass === "denied" ? "stop" : errorClass === "empty" ? "save-fixture" : "none",
      route: "direct",
      ...(status === undefined ? {} : { status }),
    };
    result.errors.push(error);
  }

  async function fetchPageWithRetries(url: string): Promise<PageOutcome> {
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
      let response: HttpResponseLike | undefined;
      let body = "";
      try {
        response = await rawFetch(url);
        body = await response.text();
      } catch {
        response = undefined;
      }

      if (response === undefined) {
        if (attempt === MAX_RETRIES) return { kind: "error", errorClass: "network", message: "fetch failed" };
        continue;
      }

      const status = response.status;
      if (status === 403 || status === 429) {
        const errorClass: ScrapeErrorClass = status === 403 ? "denied" : "quota";
        if (attempt === MAX_RETRIES) {
          return { kind: "error", errorClass, message: `HTTP ${status}`, status };
        }
        const retryAfter = retryAfterMsFrom(response);
        if (retryAfter > 0) await options.clock.sleep(retryAfter);
        continue;
      }
      if (status === 404) return { kind: "error", errorClass: "empty", message: "HTTP 404", status };
      if (status >= 200 && status < 300) return { kind: "ok", body };
      return { kind: "error", errorClass: "network", message: `HTTP ${status}`, status };
    }
    return { kind: "error", errorClass: "network", message: "fetch failed" };
  }

  let item = frontier.next();
  while (item !== null && result.records.length < maxRecords) {
    const current = item;
    const key = dedupeKeyForUrl(current.url);
    if (fetchedKeys.has(key)) {
      item = frontier.next();
      continue;
    }
    fetchedKeys.add(key);

    const origin = new URL(current.url).origin;
    if (delayMs > 0 && pacedOrigins.has(origin)) await options.clock.sleep(delayMs);
    pacedOrigins.add(origin);

    const outcome = await fetchPageWithRetries(current.url);
    if (outcome.kind === "error") {
      pushError(current.url, outcome.errorClass, outcome.message, outcome.status);
      item = frontier.next();
      continue;
    }

    try {
      const extracted = options.extract({ url: current.url, html: outcome.body, now: options.now });
      if (result.records.length < maxRecords) result.records.push(extracted.record);
    } catch {
      pushError(current.url, "schema", "extraction failed");
    }
    for (const link of extractLinks(outcome.body, current.url)) frontier.add(link, current.depth + 1);

    item = frontier.next();
  }

  result.visited = [...frontier.visited()];
  return result;
}
