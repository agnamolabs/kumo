/** Deterministic crawl tests: change.kumo.p2.crawl-extract.1. */

import { describe, expect, it } from "bun:test";

import {
  canonicalizeUrl,
  extractLinks,
  Frontier,
  isRobotsAllowed,
  parseFeed,
  parseRobotsTxt,
  parseSitemap,
  robotsUrlFor,
  runCrawl,
  type ExtractFn,
} from "../src/crawl/index.ts";
import { createFixtureFetch, FIXTURE_ORIGIN } from "../src/core/fixture.ts";
import { pageRecordId } from "../src/core/hash.ts";
import type { ClockLike, FetchLike, HeaderBag, HttpResponseLike, PageRecord } from "../src/core/types.ts";

const ROOT = "tests/fixtures/site";
const NOW = "2020-01-01T00:00:00.000Z";
const url = (pathname: string): string => new URL(pathname, FIXTURE_ORIGIN).href;
const fixtureFetch = createFixtureFetch(ROOT);

/** Tiny deterministic clock: no wall time, records every sleep. */
class VirtualClock implements ClockLike {
  private elapsed = 0;
  readonly sleeps: number[] = [];

  now(): number {
    return this.elapsed;
  }

  async sleep(ms: number): Promise<void> {
    this.sleeps.push(ms);
    this.elapsed += Math.max(0, ms);
  }
}

function mockResponse(
  urlValue: string,
  status: number,
  body: string,
  headers: Record<string, string> = {},
): HttpResponseLike {
  const values = new Map(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
  const bag: HeaderBag = { get: (name) => values.get(name.toLowerCase()) ?? null };
  return {
    status,
    ok: status >= 200 && status < 300,
    url: urlValue,
    headers: bag,
    text: async () => body,
  };
}

/** Injected extractor: no import of the extract module. */
const fixtureExtract: ExtractFn = ({ url: pageUrl, html, now }) => {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim() ?? "";
  const text =
    /<main[^>]*>([\s\S]*?)<\/main>/i
      .exec(html)?.[1]
      ?.replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim() ?? "";
  const record: PageRecord = {
    schemaVersion: 1,
    id: pageRecordId(pageUrl),
    url: pageUrl,
    title,
    text,
    kind: "page",
    extractedBy: "excerpt",
    terms: "public-page",
    retrievedAt: now,
  };
  return { record, provenance: ["html:title", "html:main"] };
};

describe("test.crawl.frontier", () => {
  it("orders breadth-first by depth then lexicographic URL and enforces depth", () => {
    const frontier = new Frontier({ startUrls: [], maxDepth: 1 });
    expect(frontier.add(url("/zeta.html"))).toBe(true);
    expect(frontier.add(url("/alpha.html"))).toBe(true);
    expect(frontier.add(url("/beta.html"))).toBe(true);
    expect(frontier.add(url("/deep/leaf.html"), 2)).toBe(false);
    expect(frontier.pending()).toBe(3);

    expect(frontier.next()).toEqual({ url: url("/alpha.html"), depth: 0 });
    expect(frontier.next()).toEqual({ url: url("/beta.html"), depth: 0 });
    expect(frontier.next()).toEqual({ url: url("/zeta.html"), depth: 0 });
    expect(frontier.next()).toBeNull();
    expect(frontier.visited()).toEqual([url("/alpha.html"), url("/beta.html"), url("/zeta.html")].sort());
  });

  it("canonicalizes and deduplicates /, /index.html and trailing slashes", () => {
    expect(canonicalizeUrl(url("/a/?x=1#fragment"))).toBe(url("/a"));
    expect(canonicalizeUrl(url("/nested/"))).toBe(url("/nested"));

    const frontier = new Frontier({ startUrls: [url("/"), url("/index.html")] });
    expect(frontier.pending()).toBe(1);
    expect(frontier.next()?.url).toBe(url("/"));
    expect(frontier.add(url("/index.html#top"))).toBe(false);
    expect(frontier.pending()).toBe(0);
    expect(frontier.visited()).toEqual([url("/")]);
  });

  it("rejects file URLs and external hosts while localOnly is true", () => {
    const local = new Frontier({ startUrls: [url("/")] });
    expect(local.add("file:///C:/tmp/page.html")).toBe(false);
    expect(local.add("https://example.com/page.html")).toBe(false);
    expect(local.add("ftp://localhost:41737/x")).toBe(false);
    expect(local.add("http://127.0.0.1:41737/ok.html")).toBe(true);

    const permissive = new Frontier({ startUrls: ["https://example.com/"], localOnly: false });
    expect(permissive.add("https://example.com/a")).toBe(true);
  });

  it("honors robots disallow for the private fixture page", async () => {
    const robots = parseRobotsTxt(await Bun.file(`${ROOT}/robots.txt`).text());
    const frontier = new Frontier({ startUrls: [url("/")], robots });
    expect(frontier.add(url("/private/blocked.html"))).toBe(false);
    expect(frontier.add(url("/article.html"))).toBe(true);
    expect(frontier.next()?.url).toBe(url("/"));
    expect(frontier.next()?.url).toBe(url("/article.html"));
  });
});

describe("test.crawl.robots", () => {
  it("parses allow, disallow, sitemap and crawl-delay deterministically", () => {
    const robots = parseRobotsTxt(
      `# comment\nUser-agent: *\nAllow: /public/\nDisallow: /\nCrawl-delay: 1.5\nSitemap: ${url("/sitemap.xml")}\n`,
    );
    expect(robots.allow).toEqual(["/public/"]);
    expect(robots.disallow).toEqual(["/"]);
    expect(robots.sitemaps).toEqual([url("/sitemap.xml")]);
    expect(robots.crawlDelayMs).toBe(1500);
    expect(robotsUrlFor(url("/index.html"))).toBe(url("/robots.txt"));
    expect(parseRobotsTxt("")).toEqual({ allow: [], disallow: [], sitemaps: [] });
  });

  it("uses longest-prefix matching, allow tie-break and empty-robots default", () => {
    expect(isRobotsAllowed(parseRobotsTxt(""), url("/anything"))).toBe(true);

    const robots = parseRobotsTxt(
      "Disallow: /\nAllow: /public/page.html\nDisallow: /private/blocked.html\nAllow: /private/\n",
    );
    expect(isRobotsAllowed(robots, url("/private/blocked.html"))).toBe(false);
    expect(isRobotsAllowed(robots, url("/public/page.html"))).toBe(true);
    expect(isRobotsAllowed(robots, url("/unknown"))).toBe(false);

    const tie = parseRobotsTxt("Disallow: /same\nAllow: /same\n");
    expect(isRobotsAllowed(tie, url("/same/page"))).toBe(true);
  });

  it("parses sitemap/feed fixtures and extracts same-origin links only", async () => {
    const sitemap = await Bun.file(`${ROOT}/sitemap.xml`).text();
    expect(parseSitemap(sitemap)).toEqual([
      url("/"),
      url("/about.html"),
      url("/article.html"),
      url("/nested/page.html"),
    ]);

    const feed = await Bun.file(`${ROOT}/feed.xml`).text();
    expect(parseFeed(feed)).toEqual([
      {
        title: "Feed Entry: Widget Update",
        link: url("/article.html"),
        description: "A feed-only summary of the Kumo widget update.",
      },
    ]);

    const index = await Bun.file(`${ROOT}/index.html`).text();
    expect(extractLinks(index, url("/"))).toEqual([
      url("/about.html"),
      url("/article.html"),
      url("/nested/page.html"),
    ]);

    const noisy =
      '<a href="mailto:a@b.c">m</a><a href="javascript:void(0)">j</a>' +
      '<a href="#top">t</a><a href="https://example.com/x">x</a>' +
      '<a href="/a?b=1#c">a</a><a href="/a">again</a>';
    expect(extractLinks(noisy, url("/"))).toEqual([url("/a")]);
  });
});

describe("test.crawl.determinism", () => {
  it("crawls the fixture site byte-identically without revisits or private pages", async () => {
    async function crawlOnce() {
      const clock = new VirtualClock();
      const calls: string[] = [];
      const countingFetch: FetchLike = async (requestUrl, init) => {
        calls.push(canonicalizeUrl(requestUrl));
        return fixtureFetch(requestUrl, init);
      };
      const result = await runCrawl({
        startUrls: [url("/")],
        fetch: countingFetch,
        clock,
        now: NOW,
        extract: fixtureExtract,
        depth: 2,
        delayMs: 0,
      });
      return { result, calls, clock };
    }

    const first = await crawlOnce();
    const second = await crawlOnce();

    expect(first.result.visited).toEqual(
      [url("/"), url("/about.html"), url("/article.html"), url("/nested/page.html")].sort(),
    );
    expect(first.result.records.length).toBeGreaterThanOrEqual(4);
    expect(first.result.records.length).toBeLessThanOrEqual(20);
    expect(first.result.records.every((record) => record.id === pageRecordId(record.url))).toBe(true);
    expect(first.result.records.every((record) => record.retrievedAt === NOW)).toBe(true);
    expect(first.result.visited.some((visited) => visited.includes("/private/"))).toBe(false);
    expect(first.result.errors).toEqual([]);

    expect(first.calls.filter((called) => called.includes("/robots.txt"))).toHaveLength(1);
    expect(first.calls.filter((called) => called.includes("/sitemap.xml"))).toHaveLength(1);
    expect(first.calls.filter((called) => called.includes("/feed.xml"))).toHaveLength(1);
    expect(new Set(first.calls).size).toBe(first.calls.length);
    expect(first.clock.sleeps).toEqual([]);
    expect(JSON.stringify(first.result)).toBe(JSON.stringify(second.result));
    expect(second.calls).toEqual(first.calls);
  });

  it("paces pages per domain without sleeping before the first fetch", async () => {
    const clock = new VirtualClock();
    const delayFetch: FetchLike = async (requestUrl) => mockResponse(requestUrl, 200, "<title>Delay</title><main>x</main>");
    const result = await runCrawl({
      startUrls: [
        url("/c.html"),
        url("/b.html"),
        url("/a.html"),
        "http://127.0.0.1:41737/z.html",
      ],
      fetch: delayFetch,
      clock,
      now: NOW,
      extract: fixtureExtract,
      delayMs: 25,
    });

    expect(result.records).toHaveLength(4);
    expect(clock.sleeps).toEqual([25, 25]);
    expect(clock.now()).toBe(50);
  });

  it("honors Retry-After through the virtual clock and records denied/quota errors", async () => {
    const clock = new VirtualClock();
    let quotaAttempts = 0;
    let deniedAttempts = 0;
    const retryFetch: FetchLike = async (requestUrl) => {
      const pathname = new URL(requestUrl).pathname;
      if (pathname === "/throttle.html") {
        quotaAttempts += 1;
        return mockResponse(requestUrl, 429, "", { "Retry-After": "2" });
      }
      if (pathname === "/forbidden.html") {
        deniedAttempts += 1;
        return mockResponse(requestUrl, 403, "");
      }
      return fixtureFetch(requestUrl);
    };

    const result = await runCrawl({
      startUrls: [url("/throttle.html"), url("/forbidden.html")],
      fetch: retryFetch,
      clock,
      now: NOW,
      extract: fixtureExtract,
      delayMs: 0,
    });

    expect(quotaAttempts).toBe(3);
    expect(deniedAttempts).toBe(3);
    expect(clock.sleeps).toEqual([2000, 2000]);
    expect(clock.now()).toBe(4000);
    expect(result.errors.filter((error) => error.class === "quota")).toHaveLength(1);
    expect(result.errors.filter((error) => error.class === "denied")).toHaveLength(1);
    expect(result.errors.every((error) => error.status === 403 || error.status === 429)).toBe(true);
  });

  it("seeds the frontier from robots sitemap, sitemap.xml and feed.xml", async () => {
    const clock = new VirtualClock();
    const calls: string[] = [];
    const seedFetch: FetchLike = async (requestUrl) => {
      const pathname = new URL(requestUrl).pathname;
      calls.push(pathname);
      if (pathname === "/") {
        return mockResponse(requestUrl, 200, "<html><head><title>Root</title></head><body><main>root</main></body></html>");
      }
      if (pathname === "/robots.txt") {
        return mockResponse(
          requestUrl,
          200,
          `User-agent: *\nAllow: /\nDisallow: /private/\nSitemap: ${url("/sitemap.xml")}\n`,
        );
      }
      if (pathname === "/sitemap.xml") {
        return mockResponse(
          requestUrl,
          200,
          `<urlset><url><loc>${url("/")}</loc></url><url><loc>${url("/about.html")}</loc></url>` +
            `<url><loc>${url("/private/blocked.html")}</loc></url></urlset>`,
        );
      }
      if (pathname === "/feed.xml") {
        return mockResponse(
          requestUrl,
          200,
          `<rss><channel><item><title>Feed</title><link>${url("/nested/page.html")}</link>` +
            `<description>seed</description></item></channel></rss>`,
        );
      }
      if (pathname === "/about.html" || pathname === "/nested/page.html") {
        return mockResponse(
          requestUrl,
          200,
          `<html><head><title>${pathname}</title></head><body><main>seeded page</main></body></html>`,
        );
      }
      return mockResponse(requestUrl, 404, "");
    };

    const result = await runCrawl({
      startUrls: [url("/")],
      fetch: seedFetch,
      clock,
      now: NOW,
      extract: fixtureExtract,
    });

    expect(result.visited).toEqual([url("/"), url("/about.html"), url("/nested/page.html")].sort());
    expect(result.visited.some((visited) => visited.includes("/private/"))).toBe(false);
    expect(calls.filter((called) => called === "/sitemap.xml")).toHaveLength(1);
    expect(calls.filter((called) => called === "/feed.xml")).toHaveLength(1);
    expect(result.errors).toEqual([]);
  });
});
