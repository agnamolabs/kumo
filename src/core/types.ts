/**
 * Shared structural types. Everything here is a Kumo-owned reimplementation of the
 * verified Topos/Craw contracts; nothing imports either project at runtime.
 */

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export interface HeaderBag {
  get(name: string): string | null;
}

export interface HttpResponseLike {
  status: number;
  ok: boolean;
  url: string;
  headers: HeaderBag;
  text(): Promise<string>;
}

export type FetchLike = (
  url: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal | null },
) => Promise<HttpResponseLike>;

export interface ClockLike {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export type DoctorStatus = "pass" | "warn" | "fail" | "missing";
export type DoctorCheck = "browser" | "fixture" | "storage" | "contract" | "craw" | "package";
export interface DoctorLine {
  check: DoctorCheck | string;
  status: DoctorStatus;
  detail: string;
}

/** Craw-compatible extractedBy enum (verified from ../craw/src/template/record.ts). */
export type ExtractedBy = "jsonld" | "embedded" | "rss" | "excerpt" | "firecrawl";

export interface PageRecord {
  schemaVersion: 1;
  id: string;
  url: string;
  title: string;
  text: string;
  kind: string;
  extractedBy: ExtractedBy;
  terms: "public-page";
  retrievedAt: string;
}

export type ScrapeErrorClass = "network" | "empty" | "challenge" | "schema" | "quota" | "denied";
export interface ScrapeError {
  url: string;
  class: ScrapeErrorClass;
  message: string;
  nextAction: "save-fixture" | "stop" | "none";
  route: string;
  status?: number;
}

export interface ScrapeResult {
  records: PageRecord[];
  errors: ScrapeError[];
}

export const SCRAPE_LIMITS = { maxPages: 20, maxRecords: 50 } as const;

/** Structural mirror of craw's PluginManifest. No runtime dependency on craw. */
export interface CrawPluginManifest {
  id: string;
  name: string;
  title: string;
  description: string;
  version: string;
  npmName: string;
  kind: "host" | "plugin";
  endpoints: string[];
  vertical: string;
  license: string;
  homepage?: string;
  layer?: "default" | "optional";
  defaultScraper?: boolean;
}

export const TOOL_IDS = ["doctor", "scrape", "crawl", "interact", "record", "replay", "mcp"] as const;
export type ToolId = (typeof TOOL_IDS)[number];

export interface ToolDescriptor {
  id: ToolId;
  title: string;
  description: string;
  inputSchema: JsonObject;
  successAssertion: string;
}

export interface ToolCallResult {
  tool: ToolId;
  ok: boolean;
  output: JsonValue;
}
