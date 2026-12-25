/**
 * Internal URL normalization shared by the crawl frontier, discovery and engine.
 * The canonical-form rule is Kumo's reimplementation of craw's
 * `canonicalUrlForPageId` (MIT, ../craw/src/template/record.ts): clear hash and
 * search, then strip one trailing slash from paths longer than "/".
 */

import { canonicalUrlForPageId } from "../core/hash.ts";

/** Absolute, hash-free, search-free, single-trailing-slash-free URL. */
export function canonicalizeUrl(url: string): string {
  return canonicalUrlForPageId(url);
}

/**
 * Frontier identity key. Extends canonicalization with the conventional
 * "/index.html" -> "/" equivalence so a linked index page cannot duplicate a
 * directory seed. Kept separate from `canonicalizeUrl` so callers still receive
 * the exact canonical URL when they ask for it.
 */
export function dedupeKeyForUrl(url: string): string {
  const canonical = canonicalizeUrl(url);
  try {
    const parsed = new URL(canonical);
    if (/index\.html?$/i.test(parsed.pathname)) {
      parsed.pathname = parsed.pathname.replace(/index\.html?$/i, "");
      if (parsed.pathname === "") parsed.pathname = "/";
      return parsed.href;
    }
  } catch {
    // Invalid URLs are rejected by the frontier; keep the canonical form here.
  }
  return canonical;
}

/**
 * Craw's direct route accepts localhost/127.0.0.1 fixtures only. Kumo mirrors
 * that local-only boundary instead of assuming a live network.
 */
export function isLocalFixtureUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    return parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1" || parsed.hostname === "[::1]";
  } catch {
    return false;
  }
}
