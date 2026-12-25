/** Public crawl surface. Zero runtime dependencies; all inputs are injected. */

export type { RobotsTxt } from "./robots.ts";
export { parseRobotsTxt, isRobotsAllowed, robotsUrlFor } from "./robots.ts";

export type { FeedItem } from "./discovery.ts";
export { parseSitemap, parseFeed, extractLinks } from "./discovery.ts";

export type { FrontierOptions, FrontierItem } from "./frontier.ts";
export { canonicalizeUrl, Frontier } from "./frontier.ts";

export type { CrawlResult, ExtractInput, ExtractFn, RunCrawlOptions } from "./engine.ts";
export { runCrawl } from "./engine.ts";
