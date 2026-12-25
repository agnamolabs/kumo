<!-- Local working copy. Source of truth: ../topos/runbook/contracts/browser-pool-extension-contract.md (read-only authority). If this copy disagrees with the authority, the authority wins. Do not edit the authority. -->

---
name: browser-pool-extension-contract
description: Required shape, interfaces and success criteria for the Kumo browser/UI testing pool extension.
---

# Contract: Browser Pool Extension (Kumo)

## Purpose

Kumo is a distinct Topos extension that unifies crawling, scraping, human-like browser
interaction, headless UI testing and session recording behind one interface. It is authored from
patterns extracted from Playwright, ghost-cursor, playwright-humanize, Remotion, Firecrawl,
Crawlee, Scrapling and Scrapezy, but **declares no runtime dependency on any of them**.

## Required shape

```text
extensions/kumo/
  src/core/          CDP client, page/session model, request queue, scheduler
  src/human/         --ghost and --humanize movement profiles
  src/crawl/         frontier, robots, dedupe, depth, crawl-delay
  src/extract/       JSON-LD, embedded JSON, RSS, schema-guided extraction
  src/record/        --record frames (deterministic) and screencast modes
  src/agent/         tool descriptors for the Topos agent loop
  src/mcp/           MCP server exposing crawl/scrape/interact/record tools
  src/cli/           bun run kumo <crawl|scrape|record|doctor|mcp>
  src/craw-plugin/   manifest() + scrape()/run()/doctor() adapter
  research/          read-only extraction notes and license matrix
  tests/             fixture-server based deterministic tests
  README.md          usage, args, package boundary
```

## Fields

| Field | Required | Rule |
|---|---|---|
| `id` | yes | Stable id `kumo`; extension directory is `extensions/kumo/`. |
| `runtime` | yes | Bun. No Node-only APIs in published entrypoints. |
| `dependencies` | yes | Empty object. Reference projects are research, never dependencies. |
| `bin` | yes | `kumo` CLI entrypoint. |
| `exports` | yes | Explicit `core`, `crawl`, `extract`, `human`, `record`, `agent`, `mcp`, `craw-plugin` subpaths. |
| `licenses` | yes | `research/` records each reference's license and attribution requirement. |

## Interface rules

| Surface | Requirement |
|---|---|
| CLI | Both `--ghost` and `--humanize` movement profiles; both `--record frames` and `--record screencast` modes; `--headless` is the default. |
| Agent | Each capability is a tool descriptor with a stable id, fixed inputs and an explicit success assertion. |
| MCP | Exposes the same tool ids as resources/tools; no hidden state between calls. |
| Scripts | Every CLI command has a deterministic script entry driven by local fixtures. |
| Craw | Implements the verified `manifest()` fields and `scrape`/`run`/`doctor` hook signatures with Kumo's own logic; emits Craw-compatible dataset paths. No runtime import of `@agnamo/craw`. |
| Package | `npm pack --dry-run` succeeds with zero dependencies and the declared exports/bin. |

## Craw compatibility (verified from the sibling checkout)

These shapes are quoted from the local `@agnamo/craw` 0.1.0 source and are the authority for the
adapter. Kumo reimplements them structurally with its own logic; it never imports craw at runtime.

- `PluginManifest` required fields: `id`, `name`, `title`, `description`, `version`, `npmName`,
  `kind` (`"host" | "plugin"`), `endpoints` (`PLUGIN_ENDPOINTS` = `scrape`, `run`, `doctor`, `plugins`),
  `vertical`, `license`; optional `homepage`, `layer`, `defaultScraper`.
- `id` must match `/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/`; Kumo's id is `kumo`.
- `CrawPlugin` hooks: `manifest` (object or `() => PluginManifest`), optional
  `scrape(urls: readonly string[], opts?: ScrapeOptions): Promise<ScrapeResult>`, optional
  `run(input: unknown): Promise<unknown>`, optional `doctor(): Promise<unknown>`.
- A module exporting only `manifest()` is a trap: craw registers its **base** scrape, not Kumo's
  logic. Kumo must export a default/plugin/crawPlugin object carrying the hooks.
- Discovery uses only real fields: `package.json` `craw.plugins`, `@agnamo/craw-*` dependencies,
  or a module under `./plugins/`. No undocumented fallback path.
- `ScrapeResult` is exactly `{ records: PageRecord[]; errors: ScrapeError[] }`. Caps: `SCRAPE_LIMITS`
  `maxPages: 20`, `maxRecords: 50`.
- `PageRecord`: `schemaVersion: 1`, non-empty `id` (sha256 of the canonical URL sliced to 16 hex),
  valid `url`, `title`, `text`, `kind`, `extractedBy` (`jsonld | embedded | rss | excerpt | firecrawl`),
  `terms: "public-page"`, ISO `retrievedAt`.
- Output paths: `storage/datasets/default/stream.jsonl` (one compact JSON per line),
  `storage/key_value_stores/default/{CONTEXT,CARD,INPUT}.json`. `CONTEXT.json` is
  `{ summary, records }` capped at 20 records / 500-char text; `CARD.json` carries `taskId`,
  `status`, `filesChanged`, `verify.notes`, and `outputs.{jsonl,context,card}`.
- Determinism conflict: craw writes an ISO `finishedAt`/`retrievedAt` clock value. Kumo's fixture
  path injects a fixed `now` so records stay byte-identical; live runs may use the clock.

## Invariants

- Zero runtime dependencies on the reference projects; extracted logic is reimplemented and attributed.
- Default suite uses a local fixture server only; live network and real browser runs are opt-in/ignored.
- Frame manifests and dataset records are deterministic: sorted, timestamp-free, byte-stable across runs.
- Generated artifacts are never hand-edited; only authoring sources change.
- A recorded session can be replayed from its frame manifest without re-running the live crawl.
- Degrading gracefully is explicit: no browser → `doctor` reports `missing`; no craw checkout → adapter reports `unavailable`.

## Validation rules

- `kumo doctor` against the fixture server reports zero failures.
- Repeated crawls of the fixture site produce byte-identical dataset records.
- Both movement profiles and both recording modes are exercised by deterministic tests.
- The craw plugin manifest contains every required field and its endpoints are callable.
- `extensions/kumo/package.json` declares no `dependencies`; a dependency appears only as an optional peer with explicit rationale and contract amendment.

## Authority

`browser-ops` owns Kumo. `test-ops` owns the validator and mutation-trap evidence. `oujiji-engineer`
owns emitted reports. `release-critic` verifies independently and never authors the work it reviews.

## Success

Assertions:
- `bun run check` and `bun run test:validate` are green with `extensions/kumo/` present.
- `extensions/kumo/package.json` has an empty `dependencies` object.
- `kumo scrape --fixture <site>` returns JSON-LD/schema records; two runs are byte-identical.
- `kumo crawl --fixture <site> --headless` writes Craw-compatible `stream.jsonl` and `CONTEXT.json`.
- `kumo record --record frames` and `kumo record --record screencast` each produce replayable artifacts.
- `kumo interact --ghost` and `kumo interact --humanize` each produce a bounded movement trace.
- `kumo mcp` exposes the agent tool ids; a deterministic test calls one successfully.
- The craw adapter's `manifest()` validates against the local sibling checkout.
- `npm pack --dry-run --prefix extensions/kumo` lists only intended files with zero dependencies.

Evidence commands:
- `bun run check`
- `bun run test:validate`
- `bunx vitest run extensions/kumo`
- `cd extensions/kumo && bun run kumo doctor --fixture ../../tests/fixtures/site`
- `npm pack --dry-run --prefix extensions/kumo`

## Prune / change authority

Any add, rename or prune of Kumo tests or capabilities cites a `change.*` id, records the reason in
`docs/issues.md` or `docs/todo.md`, and never weakens an assertion to clear a gate.
