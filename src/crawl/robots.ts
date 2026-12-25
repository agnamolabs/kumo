/**
 * robots.txt parsing and matching.
 *
 * Rule semantics follow the verified behavior of craw's direct route
 * (`../craw/src/template/fetch.ts`, MIT): longest matching path wins, an allow
 * rule wins an equal-length tie, and rules are compared against path + search.
 * Kumo reimplements that behavior with its own data shape and makes rule
 * selection user-agent independent so local fixtures stay deterministic.
 */

export interface RobotsTxt {
  allow: string[];
  disallow: string[];
  sitemaps: string[];
  crawlDelayMs?: number;
}

/** Deterministic line parser; blank lines and comments are ignored. */
export function parseRobotsTxt(text: string): RobotsTxt {
  const parsed: RobotsTxt = { allow: [], disallow: [], sitemaps: [] };

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, "").trim();
    if (line === "") continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;

    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (value === "") continue;

    if (field === "allow" || field === "disallow" || field === "sitemap") {
      const bucket = field === "allow" ? parsed.allow : field === "disallow" ? parsed.disallow : parsed.sitemaps;
      if (!bucket.includes(value)) bucket.push(value);
    } else if (field === "crawl-delay" && parsed.crawlDelayMs === undefined) {
      const seconds = Number(value.replace(",", "."));
      if (Number.isFinite(seconds) && seconds >= 0) parsed.crawlDelayMs = Math.round(seconds * 1000);
    }
  }

  return parsed;
}

function escapeRegex(value: string): string {
  return value.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
}

function ruleMatches(rulePath: string, targetPath: string): boolean {
  if (rulePath === "") return false;
  if (!rulePath.includes("*") && !rulePath.endsWith("$")) return targetPath.startsWith(rulePath);
  const anchored = rulePath.endsWith("$");
  const raw = anchored ? rulePath.slice(0, -1) : rulePath;
  const pattern = `^${raw.split("*").map(escapeRegex).join(".*")}${anchored ? "$" : ""}`;
  return new RegExp(pattern).test(targetPath);
}

type MatchedRule = { type: "allow" | "disallow"; path: string };

/** Empty robots means allowed. Longest prefix wins; allow wins an exact tie. */
export function isRobotsAllowed(robots: RobotsTxt, url: string): boolean {
  const rules: MatchedRule[] = [
    ...robots.disallow.map((path) => ({ type: "disallow" as const, path })),
    ...robots.allow.map((path) => ({ type: "allow" as const, path })),
  ];
  if (rules.length === 0) return true;

  let targetPath: string;
  try {
    const target = new URL(url);
    targetPath = `${target.pathname}${target.search}`;
  } catch {
    return true;
  }

  let matched: MatchedRule | undefined;
  for (const rule of rules) {
    if (!ruleMatches(rule.path, targetPath)) continue;
    if (
      matched === undefined ||
      rule.path.length > matched.path.length ||
      (rule.path.length === matched.path.length && rule.type === "allow")
    ) {
      matched = rule;
    }
  }
  return matched?.type !== "disallow";
}

/** Absolute robots.txt URL for an origin. Mirrors craw's `/robots.txt` probe. */
export function robotsUrlFor(origin: string): string {
  const url = new URL(origin);
  url.pathname = "/robots.txt";
  url.search = "";
  url.hash = "";
  return url.href;
}
