# Kumo plan

Kumo is a distinct Topos extension: a self-contained browser/UI testing and web-crawling pool
that can crawl, scrape, interact with human-like movement, operate headlessly, and record sessions
for deterministic replay. It is the npm-package boundary for this work (`@agnamo/kumo`).

## Non-negotiables

- **Zero runtime dependencies.** Playwright, ghost-cursor, playwright-humanize, Remotion,
  Firecrawl, Crawlee, Scrapling and Scrapezy are read as research, never installed into Topos.
  Extracted ideas are reimplemented and attributed in `research/`.
- **Bun-first.** `bun run kumo ...` is the canonical invocation; no Node-only runtime APIs in
  published entrypoints.
- **Deterministic by default.** A local fixture server backs the default suite. Live network and
  real-browser runs are opt-in and ignored.
- **One capability, every surface.** Each feature ships as a CLI command, an agent tool descriptor,
  an MCP tool, and a Craw-compatible endpoint where the contract applies.
- **Contract first.** `runbook/contracts/browser-pool-extension-contract.md` is the authority.

## Decisions already made

| Decision | Choice |
|---|---|
| Codename / package | `Kumo` / `@agnamo/kumo`, at `extensions/kumo/` |
| Movement profiles | Both, selectable with `--ghost` and `--humanize` |
| Recording modes | Both, selectable with `--record frames` and `--record screencast` |
| Headless | Default; `--headed` is the opt-in |
| Determinism | `--seed <value>` pairs with either movement profile so traces are reproducible; no wall-clock entropy in tests |
| Craw integration | Implement the verified `@agnamo/craw` plugin endpoints and dataset shape |

## Architecture

```
extensions/kumo/
  src/core/           CDP client, page/session model, request queue, scheduler, doctor
  src/human/          ghost (bezier geometry) and humanize (timing distribution) profiles
  src/crawl/          frontier, robots, dedupe, depth, crawl-delay, retries
  src/extract/        JSON-LD, embedded JSON, RSS, schema-guided extraction, markdown cleanup
  src/record/         frame manifest (deterministic) and screencast capture, replay
  src/agent/          tool descriptors with stable ids and success assertions
  src/mcp/            MCP server exposing the same tool ids
  src/cli/            bun run kumo <command> [flags]
  src/craw-plugin/    manifest(), scrape(), run(), doctor()
  research/           reference notes and license matrix (read-only extraction output)
  tests/              fixture-backed deterministic tests
  package.json        zero dependencies, explicit exports and bin
  README.md           usage
```

### Core

A minimal CDP client speaks directly to an installed Chromium over a local WebSocket. If no
browser is available, `doctor` reports `missing` rather than failing silently. The page model
owns navigation, DOM queries and event capture; the request queue owns dedupe, depth and
crawl-delay. No component imports a reference package.

### Human layer

Two interchangeable profiles implement the same `move/click/scroll/type` interface:

- `--ghost`: bezier paths with speed jitter and overshoot, derived from ghost-cursor geometry.
- `--humanize`: timing distributions and pause profiles, derived from playwright-humanize behavior.

Both emit a bounded trace so tests can assert path shape and timing bounds without a real browser.

### Crawl and extract

The frontier is a sorted, deduplicated URL queue with deterministic ordering. Extraction tries
JSON-LD, embedded JSON and RSS before schema-guided text cleanup, mirroring Craw's fallback order
and Firecrawl's schema intent. Output uses the **verified** Craw layout:
`storage/datasets/default/stream.jsonl` (one compact `PageRecord` per line),
`storage/key_value_stores/default/CONTEXT.json`, `CARD.json` and `INPUT.json`.

The Craw adapter is a **structural reimplementation, not a dependency**. It exports a default
`CrawPlugin`-shaped object with `manifest`, `scrape`, `doctor` (and `run` only if advertised) and
emits the verified record shapes: `schemaVersion: 1`, sha256-derived `id`, `extractedBy` enum,
`terms: "public-page"`, ISO `retrievedAt`. Fixture runs inject a fixed `now` so repeated crawls are
byte-identical. Because craw's `loadPlugin()` registers its base scrape for a module that exports
only `manifest()`, Kumo always carries the hooks on a real plugin object. Discovery targets the real
fields (`craw.plugins`, `@agnamo/craw-*`, or `./plugins/`); no runtime import of craw is added, so
Kumo stays a standalone zero-dependency package.

### Record and replay

- `--record frames` captures DOM/CDP frames into a timestamp-free frame manifest, then renders a
  Remotion-style composition programmatically. Replay is a pure function of the manifest.
- `--record screencast` captures the browser surface natively for real sessions. It is not used by
  default tests because its bytes are environment-dependent.

### Surfaces

- CLI: `doctor`, `crawl`, `scrape`, `interact`, `record`, `replay`, `mcp`.
- Agent: one tool descriptor per command, with fixed inputs and explicit success assertions.
- MCP: the same ids exposed as tools/resources, with no hidden state between calls.
- Craw: `manifest()` plus `scrape`/`run`/`doctor` endpoints, loaded through the sibling checkout.

## CLI surface

```sh
bun run kumo doctor [--fixture <dir>]
bun run kumo scrape <url> [--fixture <dir>] [--schema <file>]
bun run kumo crawl <url> [--fixture <dir>] [--headless] [--depth <n>] [--delay <ms>]
bun run kumo interact <url> [--ghost | --humanize] [--seed <value>] [--headless]
bun run kumo record <url> [--record frames | screencast] [--headless]
bun run kumo replay <manifest>
bun run kumo mcp [--stdio]
```

`--headed` opts out of the default headless mode. `--ghost` and `--humanize` are mutually
exclusive; `--record` accepts exactly the two declared modes.

## Phases and gates

| Phase | Output | Gate |
|---|---|---|
| 0 Read-only extraction | `research/*.md` + license matrix | Every reference has a recorded license; no install command was run |
| 1 Contract | Change id, contract, registry entries, plan | Contract exists and is referenced; success block stated |
| 2 Core | CDP client, page/session, queue, doctor | Fixture doctor passes; zero dependencies |
| 3 Crawl + extract | Frontier, extraction chain, dataset output | Two fixture crawls byte-identical |
| 4 Human + record | Both profiles, both record modes, replay | Profiles bounded; frame replay deterministic |
| 5 Surfaces | CLI, agent tools, MCP, craw adapter | Shared ids; craw manifest validates |
| 6 Package | exports/bin, README, dry-run | `npm pack --dry-run` shows zero dependencies |
| 7 Verify | Full gate suite | `bun run check`, `bun run test:validate`, evidence recorded |

## Success criteria

The full assertions and evidence commands are in
`runbook/contracts/browser-pool-extension-contract.md`. Summary:

- `bun run check` and `bun run test:validate` green with Kumo present.
- Zero declared dependencies; package dry-run clean.
- Fixture crawl, scrape, both movement profiles and both recording modes pass deterministically.
- Craw plugin manifest validates against the local sibling checkout.
- Agent and MCP tool ids match CLI command ids exactly.

## Risks

- **No browser installed** → core still testable through fixture adapters; `doctor` reports `missing`.
- **License mismatch** → if a reference cannot be adapted, only the documented behavior is reimplemented.
- **Screencast nondeterminism** → confined to opt-in mode; never used as a gate artifact.
- **Craw contract drift** → the adapter is pinned to the verified local checkout and rechecked each session.
