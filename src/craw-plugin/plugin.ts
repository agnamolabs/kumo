/**
 * Standalone structural reimplementation of the verified Craw plugin contract.
 * Kumo never imports @agnamo/craw; the shapes below are owned by Kumo.
 * Source of truth: ../topos/runbook/contracts/browser-pool-extension-contract.md
 */

import { AGENT_TOOL_IDS } from "../agent/tools.ts";
import { runDoctor, type DoctorOptions } from "../core/doctor.ts";
import { writeDataset } from "../core/output.ts";
import { SCRAPE_LIMITS, type CrawPluginManifest, type DoctorLine, type FetchLike, type HttpResponseLike, type JsonObject, type PageRecord, type ScrapeError, type ScrapeResult } from "../core/types.ts";
import { extractPageRecord } from "../extract/index.ts";

export const KUMO_MANIFEST: CrawPluginManifest = {
  id: "kumo",
  name: "kumo",
  title: "Kumo Browser Pool",
  description: "Zero-dependency browser/UI testing pool: crawl, scrape, human-like input and deterministic replay.",
  version: "0.1.0",
  npmName: "@agnamo/kumo",
  kind: "plugin",
  endpoints: ["scrape", "run", "doctor"],
  vertical: "browser-testing",
  license: "MIT",
  homepage: "https://github.com/agnamolabs/kumo",
  layer: "default",
  defaultScraper: false,
};

export function manifest(): CrawPluginManifest {
  return { ...KUMO_MANIFEST, endpoints: [...KUMO_MANIFEST.endpoints] };
}

export interface KumoScrapeOptions {
  fetch?: FetchLike;
  outDir?: string;
  now?: string | Date | (() => string | Date);
  maxPages?: number;
  maxRecords?: number;
  schema?: JsonObject;
}

function resolveNow(value: KumoScrapeOptions["now"]): string {
  const resolved = typeof value === "function" ? value() : value;
  return resolved instanceof Date ? resolved.toISOString() : resolved ?? "1970-01-01T00:00:00.000Z";
}

function defaultFetch(): FetchLike {
  return (url, init) => globalThis.fetch(url, init) as Promise<HttpResponseLike>;
}

/** Kumo's own scrape logic; returns exactly { records, errors }. */
export async function scrape(urls: readonly string[], opts: KumoScrapeOptions = {}): Promise<ScrapeResult> {
  const records: PageRecord[] = [];
  const errors: ScrapeError[] = [];
  const fetchPage = opts.fetch ?? defaultFetch();
  const now = resolveNow(opts.now);
  const maxPages = Math.min(SCRAPE_LIMITS.maxPages, opts.maxPages ?? SCRAPE_LIMITS.maxPages);
  const maxRecords = Math.min(SCRAPE_LIMITS.maxRecords, opts.maxRecords ?? SCRAPE_LIMITS.maxRecords);

  for (const url of urls.slice(0, maxPages)) {
    if (records.length >= maxRecords) break;
    if (!/^https?:$/.test(new URL(url).protocol)) {
      errors.push({ url, class: "network", message: "only http(s) URLs are supported", nextAction: "stop", route: "direct" });
      continue;
    }
    try {
      const response = await fetchPage(url);
      if (!response.ok) {
        errors.push({
          url,
          class: response.status === 403 || response.status === 429 ? "denied" : "network",
          message: `HTTP ${response.status}`,
          nextAction: "none",
          route: "direct",
          status: response.status,
        });
        continue;
      }
      const html = await response.text();
      const extraction = extractPageRecord({ url, html, now, schema: opts.schema });
      if (extraction.schemaErrors.length > 0) {
        errors.push({
          url,
          class: "schema",
          message: extraction.schemaErrors.join("; "),
          nextAction: "stop",
          route: "direct",
        });
      }
      records.push(extraction.record);
    } catch (error) {
      errors.push({
        url,
        class: "network",
        message: error instanceof Error ? error.message : String(error),
        nextAction: "save-fixture",
        route: "direct",
      });
    }
  }

  if (opts.outDir) {
    await writeDataset({
      outDir: opts.outDir,
      records,
      errors,
      now,
      taskId: "kumo:craw-plugin",
      pluginId: "kumo",
    });
  }
  return { records, errors };
}

export async function run(input: unknown): Promise<JsonObject> {
  return {
    command: "run",
    manifest: manifest() as unknown as JsonObject,
    toolIds: [...AGENT_TOOL_IDS],
    received: typeof input === "object" && input !== null ? Object.keys(input as JsonObject).sort() : [],
  };
}

export async function doctor(options: DoctorOptions = {}): Promise<DoctorLine[]> {
  return runDoctor(options);
}

export interface KumoCrawPlugin {
  manifest: () => CrawPluginManifest;
  scrape: (urls: readonly string[], opts?: KumoScrapeOptions) => Promise<ScrapeResult>;
  run: (input: unknown) => Promise<JsonObject>;
  doctor: (options?: DoctorOptions) => Promise<DoctorLine[]>;
}

/** Default export must carry hooks: craw registers base scrape for manifest-only modules. */
const plugin: KumoCrawPlugin = { manifest, scrape, run, doctor };
export default plugin;
