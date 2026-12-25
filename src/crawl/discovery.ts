/**
 * Deterministic sitemap/feed/link discovery.
 *
 * The idea comes from Scrapling's SitemapSpider, XMLFeedSpider and
 * LinkExtractor (BSD-3-Clause) and from craw's RSS/sitemap cold sources
 * (MIT). Kumo uses bounded regular expressions only: no XML or HTML parsing
 * dependency, no network access, and no order ambiguity.
 */

import { canonicalizeUrl } from "./canonical.ts";

export interface FeedItem {
  title: string;
  link: string;
  description: string;
}

function decodeEntities(value: string): string {
  return value.replace(/&(#(?:x[0-9a-f]+|\d+)|amp|lt|gt|quot|apos|nbsp);/gi, (whole, entity: string) => {
    const name = entity.toLowerCase();
    if (name === "amp") return "&";
    if (name === "lt") return "<";
    if (name === "gt") return ">";
    if (name === "quot") return '"';
    if (name === "apos") return "'";
    if (name === "nbsp") return " ";
    const numeric = name.startsWith("#x") ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
    return Number.isFinite(numeric) && numeric > 0 && numeric <= 0x10ffff ? String.fromCodePoint(numeric) : whole;
  });
}

function cleanText(raw: string): string {
  const cdata = /^<!\[CDATA\[([\s\S]*?)\]\]>$/.exec(raw.trim());
  const text = cdata ? cdata[1] ?? "" : raw;
  return decodeEntities(text.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function absoluteHttpUrl(raw: string, base?: string): string | null {
  try {
    const parsed = base === undefined ? new URL(raw) : new URL(raw, base);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return canonicalizeUrl(parsed.href);
  } catch {
    return null;
  }
}

/** URL loc elements in document order, canonicalized and deduplicated. */
export function parseSitemap(xml: string): string[] {
  const urls: string[] = [];
  for (const match of xml.matchAll(/<loc(?:\s[^>]*)?>([\s\S]*?)<\/loc>/gi)) {
    const url = absoluteHttpUrl(cleanText(match[1] ?? ""));
    if (url !== null && !urls.includes(url)) urls.push(url);
  }
  return urls;
}

/** item blocks in document order; missing fields become empty strings. */
export function parseFeed(xml: string): FeedItem[] {
  const items: FeedItem[] = [];
  for (const block of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    const body = block[1] ?? "";
    const title = /<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/i.exec(body);
    const link = /<link(?:\s[^>]*)?>([\s\S]*?)<\/link>/i.exec(body);
    const description = /<description(?:\s[^>]*)?>([\s\S]*?)<\/description>/i.exec(body);
    items.push({
      title: cleanText(title?.[1] ?? ""),
      link: cleanText(link?.[1] ?? ""),
      description: cleanText(description?.[1] ?? ""),
    });
  }
  return items;
}

/**
 * Absolute, canonicalized, same-origin http(s) anchors from an HTML fragment.
 * Fragments, mailto:, javascript:, external hosts and duplicates are dropped;
 * the remaining URLs are sorted lexicographically.
 */
export function extractLinks(html: string, baseUrl: string): string[] {
  const base = new URL(baseUrl);
  const origin = base.origin;
  const links = new Set<string>();

  for (const tag of html.matchAll(/<a\b[^>]*>/gi)) {
    const href = /(?:^|\s)href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag[0]);
    const raw = cleanText(href?.[1] ?? href?.[2] ?? href?.[3] ?? "");
    if (raw === "" || raw.startsWith("#")) continue;
    const url = absoluteHttpUrl(raw, base.href);
    if (url === null || new URL(url).origin !== origin) continue;
    links.add(url);
  }

  return [...links].sort();
}
