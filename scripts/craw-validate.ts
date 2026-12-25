/**
 * Loads the real ../craw plugin loader with lightweight module stubs (craw has no
 * node_modules in this checkout) and verifies Kumo discovery through real fields.
 * Nothing in ../craw is modified and Kumo never imports craw at runtime.
 */

import { mock } from "bun:test";
import { createFixtureFetch, FIXTURE_ORIGIN } from "../src/core/fixture.ts";
import type { CrawPluginManifest } from "../src/core/types.ts";
import kumoPlugin from "../src/craw-plugin/plugin.ts";

function schemaStub() {
  const stub: Record<string, unknown> = {};
  for (const method of ["min", "max", "url", "datetime", "optional", "describe", "array", "record"]) {
    stub[method] = () => stub;
  }
  stub.parse = (value: unknown) => value;
  return stub;
}

const z = {
  string: schemaStub,
  literal: schemaStub,
  enum: schemaStub,
  object: schemaStub,
  array: schemaStub,
  record: schemaStub,
  unknown: schemaStub,
  boolean: schemaStub,
  number: schemaStub,
  any: schemaStub,
};
mock.module("zod", () => ({ z }));
mock.module("cheerio", () => ({
  load: () => () => ({ text: () => "", html: () => "", find: () => ({ each: () => {}, first: () => ({ text: () => "" }) }) }),
}));

const failures: string[] = [];
function check(name: string, condition: boolean, detail: string): void {
  if (condition) process.stdout.write(`[pass] ${name}: ${detail}\n`);
  else failures.push(`${name}: ${detail}`);
}

// Sibling convention first (../../craw from scripts/); also support the nested
// topos/extensions/kumo layout where craw sits at the tier level, four levels
// up from this script (change.kumo.layout.1). Nothing in craw is modified.
const crawCandidates = [
  new URL("../../craw/src/plugin.ts", import.meta.url).href,
  new URL("../../../../craw/src/plugin.ts", import.meta.url).href,
];
let crawUrl = "";
for (const candidate of crawCandidates) {
  if (await Bun.file(new URL(candidate)).exists()) { crawUrl = candidate; break; }
}
if (!crawUrl) {
  process.stderr.write("[fail] craw.checkout: no craw checkout found (sibling ../craw or tier-level)\n");
  process.exit(1);
}
const craw = (await import(crawUrl)) as {
  discoverPlugins(options: { cwd: string }): Promise<CrawPluginManifest[]>;
  getPlugin(id: string): { manifest: CrawPluginManifest | (() => CrawPluginManifest); scrape?: unknown; run?: unknown; doctor?: unknown } | undefined;
  registerPlugin(plugin: unknown): CrawPluginManifest;
};

const root = `${import.meta.dir}/..`;
const discovered = await craw.discoverPlugins({ cwd: root });
const manifest = discovered.find((item) => item.id === "kumo");
check("craw.discovery", Boolean(manifest), `discoverPlugins found ${discovered.map((item) => item.id).sort().join(", ")}`);

if (manifest) {
  const required = ["id", "name", "title", "description", "version", "npmName", "kind", "endpoints", "vertical", "license"] as const;
  const missing = required.filter((field) => !manifest[field]);
  check("craw.manifest", missing.length === 0 && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(manifest.id), `required fields present; id=${manifest.id}; endpoints=${manifest.endpoints.join(",")}`);
  check("craw.npm-name", manifest.npmName === "@agnamo/kumo", `npmName=${manifest.npmName}`);
}

const loaded = craw.getPlugin("kumo");
check("craw.hooks", Boolean(loaded?.scrape && loaded?.run && loaded?.doctor), "default plugin object carries scrape/run/doctor hooks (not manifest-only)");

const result = await kumoPlugin.scrape([`${FIXTURE_ORIGIN}index.html`], {
  fetch: createFixtureFetch(`${root}/tests/fixtures/site`),
  now: "2020-01-01T00:00:00.000Z",
});
const record = result.records[0];
check(
  "craw.records",
  result.records.length === 1 &&
    record?.schemaVersion === 1 &&
    record?.terms === "public-page" &&
    record?.extractedBy === "jsonld" &&
    record?.retrievedAt === "2020-01-01T00:00:00.000Z" &&
    /^[0-9a-f]{16}$/.test(record?.id ?? "") &&
    result.errors.length === 0,
  `one JSON-LD PageRecord with 16-hex id and fixed timestamp; errors=${result.errors.length}`,
);

if (failures.length > 0) {
  process.stderr.write(`${failures.map((failure) => `[fail] ${failure}`).join("\n")}\n`);
  process.exit(1);
}
process.stdout.write("craw adapter validated through ../craw real discovery fields\n");
