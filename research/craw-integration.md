# Craw integration research

Read-only analysis of the sibling repository at `Z:\luxdev\dev\003 Tier Three Projects\craw`. No files in that repository were changed. No relative markdown links are used, so the document is safe to read from either checkout.

## Verified package facts

**Identity and packaging**

- `package.json` name: `@agnamo/craw`
- `package.json` version: `0.1.0`
- Description: `Craw base host and plugin endpoint runtime for public-page scraping.`
- Package manager: npm. Evidence: `package-lock.json` is present, the README uses `npx @agnamo/craw`, and `scripts` are npm scripts. No pnpm/yarn/bun lockfile was found.
- `"type": "module"`
- `"bin": { "craw": "./bin/craw.js" }`; `bin/craw.js` spawns `process.execPath` with `["--import", "tsx", cli, ...process.argv.slice(2)]` where `cli` resolves to `../src/cli.ts`.
- `"engines": { "node": ">=20.12" }`
- There is no `types` field in `package.json`. Consumers load TypeScript source directly through the `exports` map.

**Exports map (exact keys from `package.json`)**

- `"."`: `./src/index.ts`
- `"./plugin"`: `./src/plugin.ts`
- `"./card"`: `./src/card.ts`
- `"./dispatch"`: `./src/dispatch.ts`
- `"./template/scrape"`: `./src/template/scrape.ts`
- `"./template/fetch"`: `./src/template/fetch.ts`
- `"./template/extract"`: `./src/template/extract.ts`
- `"./template/record"`: `./src/template/record.ts`
- `"./output"`: `./src/output/index.ts`
- `"./routing"`: `./src/routing/index.ts`
- `"./doctor"`: `./src/cli/doctor.ts`

`src/index.ts` re-exports `./plugin.ts`, `./card.ts`, `./dispatch.ts`, `./template/scrape.ts`, `./template/fetch.ts`, `./template/extract.ts`, `./integrations/brightdata.ts`, `./integrations/firecrawl.ts`, `./integrations/searxng.ts`, `./template/record.ts`, `./output/index.ts`, and `./routing/index.ts`.

**Exported types and constants actually present**

- `src/plugin-types.ts`: `PluginManifest`, `CrawPlugin`, `PluginEndpoint`, `PluginKind`, `PLUGIN_ENDPOINTS`, `HOST_MANIFEST`, `UNJOBBED_PLUGIN_MANIFEST`, `FIRECRAWL_LAYER_MANIFEST`, `BRIGHTDATA_LAYER_MANIFEST`. These are re-exported by `src/plugin.ts`.
- `src/plugin.ts` additionally exports `recordSchema` as an alias of `PageRecordSchema`, plus functions `manifest`, `registerPlugin`, `unregisterPlugin`, `getPlugin`, `listPluginManifests`, `basePlugin`, `ensureBuiltins`, `discoverPlugins`, `loadPlugin`.
- `src/template/scrape.ts`: `ScrapeOptions`, `ScrapeResult`, `ScrapeError`, `ScrapeErrorClass`, `scrape`.
- `src/template/record.ts`: `PageRecord`, `PageRecordSchema`, `ExtractedBy`, `ExtractedBySchema`, `SCRAPE_LIMITS`, `ScrapeLimits`, `pageRecordId`, `canonicalUrlForPageId`, `parsePageRecord`.
- `src/template/fetch.ts`: `FetchLike`, `FetchResponseLike`, `FetchHeaders`, `FetchPage`, `FetchPageError`, `FetchPagesResult`, `FetchPagesOptions`, `FetchErrorClass`, `DelayLike`, `fetchHtmlPages`, `parseRobotsTxt`, `isRobotsAllowed`.
- `src/card.ts`: `CardResult`, `CardResultSchema`, `CardStatus`, `CardStatusSchema`, `buildCardResult`, `parseCardResult`.
- `src/output/context.ts`: `ContextFile`, `ContextSummary`, `BuildSummaryInput`, `buildContext`, `buildSummary`, `buildOutput`.
- `src/output/stream.ts`: `STREAM_FILENAME`, `DEFAULT_STREAM_RELATIVE`, `StreamPathOptions`, `resolveStreamPath`, `formatPageRecordLine`, `appendPageRecord`.
- `src/cli/doctor.ts`: `DoctorLine`, `DoctorStatus`, `DoctorCheck`, `DoctorFs`, `RunDoctorOptions`, `runDoctor`, `formatDoctorLine`, `formatDoctorOutput`, `doctorExitCode`.
- No standalone JSON Schema file for plugin manifests was found. The authoritative shapes are the TypeScript types in `src/plugin-types.ts` and the zod schemas `PageRecordSchema` and `CardResultSchema`.

**CLI commands**

From `printHelp()` in `src/cli.ts`:

- `craw` — opens the interactive plugin command TUI
- `craw scrape <url...>` — scrape public pages with the selected plugin
- `craw doctor` — check cold-start prerequisites without secrets
- `craw plugins [--json]` — list host and discovered plugin manifests
- `craw <plugin> scrape <url>` — dispatch scrape through a loaded plugin
- `craw <plugin> doctor` — dispatch doctor through a loaded plugin
- `craw <plugin> run` — dispatch run; `dispatchRun` receives `{ args: positional.slice(2), flags }`
- `craw help` — show help

README examples also use `npx @agnamo/craw scrape --schema schema.json https://example.com`, `npx @agnamo/craw scrape --route brightdata https://example.com`, `npx @agnamo/craw scrape --route search "site:example.com docs"`, and `npx @agnamo/craw firecrawl scrape https://example.com`.

Flag facts from code: `pluginIdFromFlags()` reads `flags.plugin ?? flags.p`; `buildScrapeInput()` reads `max-pages`/`maxPages`, `max-records`/`maxRecords`, `route`, and `schema`; `ROUTE_NAMES` is `["direct", "search", "datacenter", "residential", "brightdata", "custom"]`.

## Plugin contract

**Exact `PluginManifest` type** from `src/plugin-types.ts`:

```ts
export type PluginManifest = {
  id: string;
  name: string;
  title: string;
  description: string;
  version: string;
  npmName: string;
  kind: PluginKind;
  endpoints: PluginEndpoint[];
  vertical: string;
  license: string;
  homepage?: string;
  layer?: "default" | "optional";
  defaultScraper?: boolean;
};
```

`PluginKind = "host" | "plugin"`. `PLUGIN_ENDPOINTS = ["scrape", "run", "doctor", "plugins"] as const`; `PluginEndpoint = (typeof PLUGIN_ENDPOINTS)[number] | string`. The README states the required fields as `id`, `name`, `title`, `description`, `version`, `npmName`, `kind`, `endpoints`, `vertical`, `license`, with optional `homepage`. The type also permits `layer` and `defaultScraper`.

**Exact `CrawPlugin` type** from `src/plugin-types.ts`:

```ts
export type CrawPlugin = {
  manifest: PluginManifest | (() => PluginManifest);
  scrape?: (urls: readonly string[], opts?: ScrapeOptions) => Promise<ScrapeResult>;
  run?: (input: unknown) => Promise<unknown>;
  doctor?: () => Promise<unknown>;
};
```

`manifest` may be a static object or a `manifest()` function. The README example declares `export function manifest()` and a default export with `satisfies CrawPlugin`. Runtime registration is done by `registerPlugin(plugin: CrawPlugin): PluginManifest`, which calls `materializeManifest()` (spreads the manifest and copies `endpoints`) and validates `id` against `/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/`. No other manifest field is validated at runtime.

**Endpoint behavior in `src/dispatch.ts`**

- `dispatchScrape(urls, flags, pluginId = "craw")`: builds `ScrapeModeInput`, validates URLs and limits, then calls `plugin.scrape(input.startUrls, { route: pluginId === "brightdata" ? "brightdata" : input.route, schema: pluginId === "firecrawl" ? input.schema ?? { type: "object" } : input.schema, maxPages: input.maxPages, maxRecords: input.maxRecords })`. If `plugin.scrape` is absent it returns `plugin ${pluginId} does not expose scrape` with exit code `2`.
- `dispatchRun(pluginId, input)`: calls `plugin.run(input)` and returns `JSON.stringify(value, null, 2)`. Absence of `run` gives exit code `2`.
- `dispatchDoctor(pluginId = "craw")`: calls `plugin.doctor()` if present, otherwise `runDoctor()`. If the result is an array it is formatted by `formatDoctorOutput()` and exit code comes from `doctorExitCode()`; otherwise it is JSON-stringified and exit code is `0`.
- `ScrapeResult` is `{ records: PageRecord[]; errors: ScrapeError[] }`. `ScrapeOptions` is `{ fetch?: FetchLike; outDir?: string; now?: string | Date | (() => string | Date); delay?: DelayLike; env?: NodeJS.ProcessEnv; route?: RouteName; schema?: unknown; maxPages?: number; maxRecords?: number }`.

**Discovery, quoted from `src/plugin.ts` and the README**

`discoverPlugins(options: { cwd?: string; packageJson?: string } = {}): Promise<PluginManifest[]>` enumerates specs from:

- `package.json` field `craw.plugins` (read as `pkg.craw?.plugins ?? []`, typed `craw?: { plugins?: string[] }`).
- Dependencies and devDependencies whose names start with `@agnamo/craw-`, plus the exact name `unjobbed`.
- Local entries under `./plugins/` where the entry is a directory or its name ends with `.ts`, `.js`, or `.mjs`.

`loadPlugin(spec, cwd = process.cwd())` resolves specs starting with `.` or absolute paths against `cwd`, converts absolute paths with `pathToFileURL`, dynamically imports, and selects the plugin object as `mod.default ?? mod.plugin ?? mod.crawPlugin`. If none is present but `typeof mod.manifest === "function"`, it registers `{ manifest: mod.manifest, scrape }` — i.e. the **base host scrape**, not plugin-specific logic. Otherwise it throws `Craw plugin ${spec} did not export a plugin or manifest()`.

Additional `craw-jobs` fallback candidates are tried only when `getPlugin("craw-jobs")` is absent: `process.env.CRAW_JOBS_PLUGIN`, `path.join(cwd, "src/craw-plugin.ts")`, `path.join(cwd, "src/craw-plugin.js")`, `path.resolve(cwd, "../unjobbed/src/craw-plugin.ts")`, and `path.resolve(here, "../../../../Plugins/unjobbed/src/craw-plugin.ts")`.

`ensureBuiltins()` registers only `hostPlugin`, `firecrawlPlugin`, and `brightdataPlugin`. `UNJOBBED_PLUGIN_MANIFEST` is an exported constant, not a builtin registration.

`craw plugins --json` writes the envelope `{ "plugins": [...] }`. `site/plugins.json` is a static marketplace mirror of that payload and includes `craw`, `firecrawl`, `brightdata`, and `craw-jobs`; it is not the runtime registry.

## Output shapes

**`storage/datasets/default/stream.jsonl`**

- Constants in `src/output/stream.ts`: `STREAM_FILENAME = "stream.jsonl"` and `DEFAULT_STREAM_RELATIVE = path.join("storage", "datasets", "default", STREAM_FILENAME)`.
- `resolveStreamPath()` returns `path.resolve(cwd, DEFAULT_STREAM_RELATIVE)` by default. With `ScrapeOptions.outDir` it returns `path.join(options.outDir, "datasets", "default", STREAM_FILENAME)`. `dispatchScrape()` does not pass `outDir`, so CLI runs use the current working directory path.
- `appendPageRecord()` calls `parsePageRecord(value)` (zod `PageRecordSchema`) before `fs.appendFile(filePath, formatPageRecordLine(record), "utf-8")`; `formatPageRecordLine()` is `${JSON.stringify(record)}\n` — one compact JSON object per line.

`PageRecordSchema` fields, quoted from `src/template/record.ts`:

```ts
{
  schemaVersion: z.literal(1),
  id: z.string().min(1),
  url: z.string().url(),
  title: z.string(),
  text: z.string(),
  kind: z.string(),
  extractedBy: ExtractedBySchema, // "jsonld" | "embedded" | "rss" | "excerpt" | "firecrawl"
  terms: z.literal("public-page"),
  retrievedAt: z.string().datetime(),
}
```

`id` is produced by `pageRecordId(url)`: sha256 of `canonicalUrlForPageId(url)` sliced to 16 hex characters. `canonicalUrlForPageId()` clears `hash` and `search` and strips one trailing slash for paths longer than `/`.

`ScrapeError` fields from `src/template/scrape.ts`:

```ts
{
  url: string;
  class: "network" | "empty" | "challenge" | "schema" | "quota" | "denied";
  message: string;
  nextAction: "save-fixture" | "stop" | "none";
  route: RouteName;
  status?: number;
}
```

**`storage/key_value_stores/default/CONTEXT.json`**

- In `dispatchScrape()`: `kvDir = path.resolve(process.cwd(), "storage/key_value_stores/default")`, `inputPath = path.join(kvDir, "INPUT.json")`, `contextPath = path.join(kvDir, "CONTEXT.json")`, `cardPath = path.join(kvDir, "CARD.json")`.
- `INPUT.json` is also written, containing `{ ...input, plugin: pluginId }`; `input` is `ScrapeModeInput` with `mode: "scrape"`, `startUrls`, `maxPages`, `maxRecords`, `route?`, `schema?`.
- `CONTEXT.json` shape from `src/output/context.ts`:

```ts
type ContextFile = {
  summary: ContextSummary;
  records: PageRecord[];
};

type ContextSummary = {
  totalOutput: number;
  perSource: Record<string, number>;
  errors: Record<string, string[]>;
  seenTruncated: boolean;
  finishedAt: string;
};
```

- Cap fields from the same file: `OUTPUT_RECORD_CAP = 50`, `CONTEXT_RECORD_CAP = 20`, `CONTEXT_FIELD_MAX = 500`. `buildContext()` slices records to `CONTEXT_RECORD_CAP` and truncates `text` to `CONTEXT_FIELD_MAX`. `dispatchScrape()` calls `buildContext(result.records, { totalOutput, perSource, errors, seenTruncated, finishedAt })` with `perSource: { [pluginId]: result.records.length }`, errors grouped by `error.class`, `seenTruncated: false`, and a generated ISO `finishedAt`. `buildOutput()` exists but is not called by `dispatchScrape()`.

**`storage/key_value_stores/default/CARD.json`**

- `CardResultSchema` from `src/card.ts`:

```ts
{
  taskId: z.string().min(1),
  status: z.enum(["ok", "error", "partial"]),
  filesChanged: z.array(z.string()),
  verify: z.object({
    typecheck: z.boolean().optional(),
    tests: z.boolean().optional(),
    notes: z.string().optional(),
  }),
  outputs: z.record(z.string(), z.string()),
}
```

- `buildCardResult()` always sets `verify.notes` to `"local scrape"` unless overridden.
- `dispatchScrape()` constructs it with `taskId: \`${pluginId}:scrape\``, `status: result.records.length === 0 ? "error" : result.errors.length > 0 ? "partial" : "ok"`, `filesChanged: [inputPath, contextPath, jsonlPath, cardPath]`, and `outputs: { jsonl: jsonlPath, context: contextPath, card: cardPath }`. These path values are absolute because they derive from `process.cwd()`.
- Note: README line 20 says `CARD.json` is written in the current working directory; the implementation writes it under `storage/key_value_stores/default/CARD.json`.

`DoctorLine` shape from `src/cli/doctor.ts`, relevant if a plugin's `doctor()` returns an array: `{ check: DoctorCheck; status: DoctorStatus; detail: string }`, where `DoctorStatus = "pass" | "warn" | "fail" | "missing"` and `DoctorCheck` includes `"node" | "storage" | "playwright" | "bind" | "token" | "firecrawl" | "brightdata" | "searxng"`.

## Integration options for Kumo

**Option 1 — implement craw-compatible endpoints (recommended).** Export a default object satisfying `CrawPlugin` with `manifest`, `scrape`, and `doctor` (and `run` only if `endpoints` advertises `"run"`). Make craw load it through the real discovery paths: a `craw.plugins` entry in `package.json`, a dependency named `@agnamo/craw-*`, or a module under `./plugins/`. Inside `scrape`, delegate static public pages to craw's own `scrape(urls, opts)` so `PageRecord` construction, redaction, robots handling, and error classes stay identical; use Kumo's browser only for JS-dependent pages and emit the same `PageRecord`/`ScrapeResult` shape. This is the only option craw's CLI actually dispatches through.

**Option 2 — adapter/wrapper.** Keep Kumo's core independent of craw and add a thin `CrawPlugin` shim (for example a proposed `./plugins/kumo.ts`) that imports Kumo, maps its internal records to `PageRecord`, and returns `{ records, errors }`. Use this if Kumo must not import `@agnamo/craw` types or if its runtime graph conflicts with craw's Node/tsx setup. It requires maintaining an explicit field mapping (`schemaVersion`, `id`, `url`, `title`, `text`, `kind`, `extractedBy`, `terms`, `retrievedAt`).

**Option 3 — shared fixture format only.** Have Kumo write `storage/datasets/default/stream.jsonl`, `storage/key_value_stores/default/CONTEXT.json`, and `storage/key_value_stores/default/CARD.json` directly. This is useful for offline interoperability and fixture-based tests, but it does not make craw discover or invoke Kumo: craw only dispatches registered `CrawPlugin` hooks.

Recommendation: Option 1, with the browser-specific code kept behind the `scrape` hook. Reason: craw's `resolveDispatchPlugin()`/`getPlugin()` path is driven by registered manifests and hooks, so `craw <plugin> scrape <url>` will ignore a mere fixture writer. Reusing craw's base `scrape` for static pages removes contract drift, while the manifest + hook surface keeps Kumo invokable from both the CLI and the TUI plugin menus.

## Minimal compatibility checklist

1. Create a module under `./plugins/` (proposed: `./plugins/kumo.ts`) or add its package spec to the consuming `package.json` under `"craw": { "plugins": [...] }`; alternatively publish under a name starting with `@agnamo/craw-`. Use only real discovery fields; no fallback to an undocumented path.
2. Export a default object satisfying `CrawPlugin`: `manifest` plus `scrape` and `doctor` at minimum. Add `run` only if `manifest().endpoints` includes `"run"`. Do not rely on a bare `export function manifest()` — that fallback registers craw's base `scrape`, not Kumo's logic.
3. Return a manifest with `id`, `name`, `title`, `description`, `version`, `npmName`, `kind`, `endpoints`, `vertical`, `license`; use `kind: "plugin"` and ensure `id` matches `/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/`. A proposed id is `kumo`; it is not present in the craw repo.
4. Implement `scrape(urls: readonly string[], opts?: ScrapeOptions): Promise<ScrapeResult>` returning exactly `{ records, errors }`. Accept `opts.route`, `opts.schema`, `opts.maxPages`, `opts.maxRecords`, and respect `SCRAPE_LIMITS` (`maxPages: 20`, `maxRecords: 50`).
5. Make every record satisfy `PageRecordSchema`: `schemaVersion: 1`, non-empty `id`, valid `url`, `title`, `text`, `kind`, `extractedBy` from the allowed enum, `terms: "public-page"`, and ISO `retrievedAt`.
6. Implement `doctor(): Promise<unknown>` returning either a `DoctorLine[]` (`check`, `status`, `detail`) or a JSON-serializable value. Avoid printing secrets.
7. Serve the local fixture site over `http://127.0.0.1:<port>/...` or `http://localhost:<port>/...`. `validateScrapeUrls()` rejects other protocols unless `route === "search"`, and craw's direct route honors `robots.txt` by default.
8. Verify discovery with `npx @agnamo/craw plugins --json`; the `{ "plugins": [...] }` envelope must contain the Kumo `id`, `npmName`, `kind`, `vertical`, and actual hooks.
9. Dispatch using the real CLI form `craw <plugin> scrape <url>` with Kumo's `id` substituted; success requires `plugin.scrape` to exist and at least one record, otherwise exit code is `1` or `2`.
10. Inspect the run artifacts: each line of `storage/datasets/default/stream.jsonl` parses as a `PageRecord`; `storage/key_value_stores/default/CONTEXT.json` has `summary` and `records`; `storage/key_value_stores/default/CARD.json` has `taskId`, `status`, `filesChanged`, `verify.notes`, and `outputs` with keys `jsonl`, `context`, `card`. Also confirm `INPUT.json` contains `"plugin": "<kumo id>"`.

## Risks and mismatches

- **Fetch-based host vs headless browser.** `defaultFetch()` uses `globalThis.fetch`, `fetchHtmlPages()` uses plain HTTP responses, and `extractPage()` uses `cheerio`. No Playwright/Puppeteer dependency is in `dependencies`. `runDoctor()` only probes whether `playwright` can be imported and labels it `"optional"` / `"not required"`. Craw will not execute JavaScript for Kumo. If Kumo needs rendered DOM, either inject rendered HTML through `ScrapeOptions.fetch` or own the navigation locally and return normalized `PageRecord`s.
- **Challenge handling is not browser escalation.** `isChallengeHtml()` detects marker strings and `scrape()` emits `class: "challenge"`, `nextAction: "stop"`. 401/403 become `class: "denied"`. Bright Data is only used with an explicit `--route brightdata` and `BRIGHTDATA_API_TOKEN`; README states direct 403s are never silently upgraded.
- **Route and URL constraints.** `ROUTE_NAMES` is fixed, and `validateScrapeUrls()` only allows `http:`/`https:` except for `route === "search"`. A `file://` fixture will be rejected. `--route search` requires local SearXNG JSON via `SEARXNG_URL`.
- **Local-only sidecars.** `isLocalUrl()` accepts only `localhost` and `127.0.0.1`. Public `FIRECRAWL_URL`, `FIRECRAWL_API_URL`, or `SEARXNG_URL` values are ignored or rejected by the bind doctor check.
- **Documentation drift.** README says `CARD.json` is in the current working directory; code writes `storage/key_value_stores/default/CARD.json`. Trust `src/dispatch.ts` for implementation.
- **Discovery surface drift.** `craw plugins --json` calls `discoverPlugins()`, but the TUI slash command `/plugins --json` calls `listPluginManifests()`. A plugin registered after TUI startup may be absent from that particular slash output.
- **Manifest-only registration trap.** A module exporting only `manifest()` is discoverable, but `loadPlugin()` registers the base `scrape` hook for it. Kumo-specific behavior requires a default/plugin/crawPlugin export carrying hooks.
- **Output caps differ.** `stream.jsonl` can hold up to `maxRecords` (`50`) records, while `CONTEXT.json` stores at most `CONTEXT_RECORD_CAP` (`20`) with `text` truncated to `CONTEXT_FIELD_MAX` (`500`). Consumers must not treat `CONTEXT.json.records` as the full dataset.
- **When to delegate vs handle locally.** Delegate static public pages, JSON-LD/embedded JSON/RSS extraction, robots/pacing/retries, record id hashing, redaction, and output-file writing to craw's `scrape`/`dispatchScrape` path. Handle Kumo locally only for JS-rendered/interactive/authenticated flows, then normalize into the same `PageRecord`/`ScrapeResult` types. For challenged or denied pages, make the route/credential decision explicitly; do not implement silent fallback that craw itself deliberately avoids.

## Secondary reference license matrix (change.launch.wavee.kumo.1)

Completeness audit: docs/release/kumo-reference-completeness.json (20 references inventoried;
all 10 primary references have table rows and complete extractions). These secondary references
are cited across the research files; rows below close the matrix coverage gap with verified
facts and explicit boundaries. No license was inferred from an un-fetched page.

| Reference | Where cited | License evidence | Status |
| --- | --- | --- | --- |
| `@agnamo/craw-jobs` (unjobbed) | extraction-and-video.md (embedded JSON, cold sources) | MIT declared in craw's UNJOBBED_PLUGIN_MANIFEST and site/plugins.json (on-disk verified); upstream LICENSE absent | Row added to extraction-and-video.md table; provisional until upstream LICENSE read |
| puppeteer-humanize | browser-control.md (playwright-humanize lineage) | Explicitly unverified in browser-control.md; no URL cited | Lineage credit only; no extraction claimed; license unprovable from disk |
| Puppeteer | browser-control.md (Playwright NOTICE quote) | Apache-2.0 via the quoted Playwright NOTICE; no independent LICENSE read recorded | Lineage credit only; no extraction claimed |
| Parsel | extraction-and-video.md (Scrapling translator note) | BSD per the quoted Scrapling README; exact variant/version unstated | Lineage credit only; keep upstream BSD attribution for adapted translator code |
| Bright Data | craw-integration.md (route mentions) | Not stated in research; the MIT field on craw's BRIGHTDATA_LAYER_MANIFEST covers craw-side adapter code, not the service | Service mention only; license unverified |
| SearXNG | craw-integration.md (local-only route) | Not stated in research | Service mention only; license unverified |
| cheerio | craw-integration.md (craw dependency ^1.2.0) | Not stated in research | Incidental implementation mention; not a Kumo extraction source |
| Apify | extraction-and-video.md (Actor path mention) | Not stated in research | Platform mention only; license unverified |
| tsx | craw-integration.md (craw dependency ^4.23.15) | Not stated in research | Incidental implementation mention |
| zod | craw-integration.md (craw dependency ^4.6.5) | Not stated in research | Incidental implementation mention |
