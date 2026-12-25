# Handoff prompt: implement Kumo (standalone sibling project)

Copy everything below this line into a fresh agent session. It is self-contained.

---

You are implementing **Kumo** in a standalone project at
`Z:\luxdev\dev\003 Tier Three Projects\kumo` — a **sibling folder of `topos` and `craw`**, not inside
Topos. Topos remains the upstream authority you **read but never edit**.

## Paths (resolve these first)

| What | Path |
|---|---|
| Your project root (Kumo) | `Z:\luxdev\dev\003 Tier Three Projects\kumo` (hereafter `<kumo>`) |
| Topos authority (read-only) | `../topos` from `<kumo>` |
| Craw integration target (read-only) | `../craw` from `<kumo>` |
| Topos agent manual | `../topos/AGENTS.md` and `../topos/runbook/README.md` |
| Contract authority | `../topos/runbook/contracts/browser-pool-extension-contract.md` |
| Plan | `../topos/extensions/kumo/PLAN.md` |
| Research notes | `../topos/extensions/kumo/research/{browser-control, extraction-and-video, craw-integration}.md` |
| Registry | `../topos/runbook/registry.json` (11 agents / 18 skills / 10 workflows / 13 contracts) |

Read the manual, contract, plan and all three research notes before writing any code. Keep a local
copy of the contract at `<kumo>/contracts/browser-pool-extension-contract.md` with a header naming
`../topos/runbook/contracts/browser-pool-extension-contract.md` as its source of truth. If the
authority and your copy disagree, the authority wins. **Never edit anything under `../topos` or
`../craw`.**

## Objective

Build **Kumo** (`@agnamo/kumo`): a standalone, zero-runtime-dependency browser/UI testing pool
that crawls, scrapes, interacts with human-like movement, runs headless, and records/replays
sessions. It must interoperate with `../craw` (`@agnamo/craw`) and be publishable as its own npm
package. The name stays **Kumo**; the package boundary moves out of Topos into `<kumo>`.

## Hard constraints (non-negotiable)

1. **Zero runtime dependencies.** Playwright, ghost-cursor, playwright-humanize, Remotion,
   Firecrawl, Crawlee, Scrapling and Scrapezy are **research material only**. Never run
   `npm/bun install` for them, never add them to any `package.json`, never add `node_modules`.
   Reimplement their ideas yourself and attribute them in comments and research notes.
2. **No runtime imports of `@agnamo/craw` or Topos.** The adapter structurally reimplements the
   verified craw contract, so Kumo stays standalone. Topos is read only during development; nothing
   in `src/` or published files may import from `../topos`.
3. **Contract first.** Open a `change.*` id, cite the local contract copy and the Topos authority,
   and state the success block before editing. No implementation without that.
4. **Deterministic tests.** No network, clock, `Math.random` or order dependence in default tests.
   Every behavior change ships a test under `<kumo>/tests/**/*.test.ts`. Use a seeded RNG and a
   virtual clock. Live network and real-browser runs are opt-in/ignored.
5. **Explicit success block.** Assertions and evidence commands are reproduced at the end. Do not
   declare done until every one is demonstrated with verbatim output.
6. **Sources of truth win.** The Topos contract, research notes and registry beat code comments,
   chat history and assumptions. Never edit an authority to make a test pass.
7. **Gates before done.** Your own `package.json` scripts are the gates: `test`, `typecheck`, `doctor`,
   `check`, `pack:dry`. A green typecheck alone is not done. Generated artifacts come from pure
   emitters; never hand-edit them. Optionally run `cd ../topos && bun run validate` read-only to
   confirm the authority is still intact.
8. **Ownership.** You own `<kumo>`. In the Topos governance model `browser-ops` owns this extension,
   `test-ops` owns validator/probe evidence, `oujiji-engineer` owns emitted reports, and
   `release-critic` verifies independently. Adopt those roles as reviewers of your work; do not let
   a reviewer author what it reviews.
9. **Loop:** discover → specify → implement → verify. Never skip a phase.

## Decisions already made

| Decision | Choice |
|---|---|
| Codename / package | `Kumo` / `@agnamo/kumo`, now at `<kumo>` (sibling of Topos) |
| Movement profiles | Both, `--ghost` and `--humanize` (mutually exclusive) |
| Recording modes | Both, `--record frames` (deterministic) and `--record screencast` (native) |
| Headless | Default; `--headed` is the opt-in |
| Determinism | `--seed <value>` pairs with a profile; virtual clock, no wall-clock entropy in tests |
| Craw integration | Implement verified `CrawPlugin` endpoints with Kumo's own logic; no craw import |
| Topos relationship | Read-only authority via `../topos`; no runtime or package dependency on it |

## Research findings you must honor (full detail in `../topos/extensions/kumo/research/`)

**Licenses.** Playwright = Apache-2.0 (NOTICE), ghost-cursor = MIT, playwright-humanize = MIT,
Crawlee = Apache-2.0, Scrapling = BSD-3-Clause, Craw = MIT — adaptable with notices.
**Firecrawl core = AGPL-3.0 and Remotion = custom two-tier license — do NOT vendor their code**;
reimplement only documented behavior/models. Scrapezy's hosted core is closed; only its MIT MCP
server is adaptable. Mirror behavior, not source.

**Browser / human layer:**
- ghost-cursor: cubic Bezier with one-sided anchors, spread 2..200; Fitts step count
  `fitts(d,w)=2*log2(d/w+1)`, `MIN_STEPS=25`; overshoot when distance > 500 (radius `120*sqrt(rand)`,
  return with spread 10); non-central box point sampling; click choreography (hesitate → pressed →
  hold → released → moveDelay); wheel stepping 1..100; CDP `Input.dispatchMouseEvent` /
  `DOM.getContentQuads`.
- playwright-humanize: `typeInto(text, { mistakes:{chance,delay:{min,max}},
  delays:{space:{chance,min,max}} })` — per-key jitter, typo injection, space pauses.
- Playwright patterns: CDP sessions, isolated contexts, strict re-resolving locators, actionability
  gate (visible/stable/receives-events/enabled/not-inert), tracing, HAR, video, route interception.
- `--ghost` = movement/geometry; `--humanize` = typing/timing. Profiles change only input
  geometry/timing — never locator resolution, actionability, artifacts, or interception. No evasion
  claims.

**Extraction / video:**
- Ordered chain with provenance: JSON-LD → microdata → RDFa → embedded JSON (`__NEXT_DATA__`, Nuxt,
  Apollo, Redux, Remix) → RSS/sitemap → DOM heuristics. Fail closed; prefer deterministic extractors;
  model cleanup opt-in and recorded.
- Schema validation of required fields/types; deterministic main-content markdown filter preserving
  headings/lists/tables/code/links/images.
- Durable dedup queue, bounded concurrency, per-domain delay, retry honoring `Retry-After`,
  blocked-response handling, checkpointing, persisted sessions.
- Adaptive selectors as multiple candidates + text/attribute/DOM-position similarity, locally.
- Video: pure `renderFrame(frameIndex, props)`, JSON-serializable composition manifest, explicit
  frame ranges, single-frame export, image-sequence → encoder. Screencast = `getDisplayMedia()` +
  `MediaRecorder` with `isTypeSupported()`; never label it deterministic.

**Craw contract (verified from `../craw`):**
- `PluginManifest` required: `id`, `name`, `title`, `description`, `version`, `npmName`,
  `kind` (`"host" | "plugin"`), `endpoints` (from `scrape`, `run`, `doctor`, `plugins`), `vertical`,
  `license`; optional `homepage`, `layer`, `defaultScraper`. `id` matches
  `/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/`; use `kumo`.
- `CrawPlugin`: `manifest`, `scrape(urls, opts?)`, `run(input?)`, `doctor()`. Export a **default plugin
  object carrying the hooks** — a module with only `manifest()` makes craw register its base scrape.
- `ScrapeResult` = `{ records: PageRecord[]; errors: ScrapeError[] }`. Caps: `maxPages: 20`,
  `maxRecords: 50`.
- `PageRecord`: `schemaVersion: 1`, `id` = sha256(canonical URL) sliced to 16 hex, valid `url`,
  `title`, `text`, `kind`, `extractedBy` (`jsonld | embedded | rss | excerpt | firecrawl`),
  `terms: "public-page"`, ISO `retrievedAt` (fixed `now` in fixtures).
- Outputs: `storage/datasets/default/stream.jsonl` (one compact JSON per line),
  `storage/key_value_stores/default/{CONTEXT,CARD,INPUT}.json`. `CONTEXT.json` = `{ summary, records }`
  capped at 20 records / 500-char text; `CARD.json` has `taskId`, `status`, `filesChanged`,
  `verify.notes`, `outputs.{jsonl,context,card}`.
- Discovery only via `craw.plugins`, `@agnamo/craw-*`, or `./plugins/`. Fixture URLs must be
  `http://localhost` or `http://127.0.0.1`; `file://` rejected; direct route honors robots.txt.
- To smoke-test, load your plugin through `../craw` via its real discovery fields; do not add craw as
  a dependency of Kumo.

## Target layout (rooted at `<kumo>`, not in Topos)

```
<kumo>/
  contracts/browser-pool-extension-contract.md   local copy, names ../topos authority
  src/core/           CDP client, page/session, queue, scheduler, doctor
  src/human/          ghost + humanize profiles, seeded RNG, virtual clock
  src/crawl/          frontier, robots, dedupe, depth, delay, retries, sitemap/RSS
  src/extract/        extractor chain, schema validation, markdown, adaptive selectors
  src/record/         frame manifest + pure renderer, screencast, replay
  src/agent/          tool descriptors with stable ids and success assertions
  src/mcp/            MCP server with the same tool ids
  src/cli/            bun run kumo <command> [flags]
  src/craw-plugin/    default CrawPlugin: manifest(), scrape(), doctor(), optional run()
  tests/fixtures/site local fixture site; tests/**/*.test.ts deterministic, no live network
  package.json        zero dependencies, exports + bin, scripts: test/typecheck/doctor/check/pack:dry
  README.md           usage and the ../topos read-only relationship
```

## CLI surface

```sh
bun run kumo doctor [--fixture <dir>]
bun run kumo scrape <url> [--fixture <dir>] [--schema <file>]
bun run kumo crawl <url> [--fixture <dir>] [--headless] [--depth <n>] [--delay <ms>]
bun run kumo interact <url> [--ghost | --humanize] [--seed <value>] [--headless]
bun run kumo record <url> [--record frames | screencast] [--headless]
bun run kumo record <url> --live --video [--fps <n>] [--duration <ms>] [--ffmpeg <path>] [--cdp <endpoint>]
bun run kumo replay <manifest>
bun run kumo mcp [--stdio]
```

CLI command ids, agent tool ids and MCP tool ids must match exactly. `--headed` opts out of headless.
`--live --video` writes a real H.264 MP4 from CDP page frames. It is a non-deterministic capture of one run
(`"deterministic": false` in its manifest and output), encoded by the external `ffmpeg` program, which is
not a dependency: `dependencies` and `devDependencies` stay empty. The command exits non-zero instead of a
video when navigation fails, the first and last frames are identical, ffmpeg or ffprobe is missing, or
`ffprobe` disagrees with the capture. `--video` requires `--live` on the command line and in the agent
executor. `src/record/video.ts` holds the pure parts; `tests/video.test.ts` covers them without a real process.

## Implementation phases (execute in order; gate each)

- **P0 Orient**: resolve the paths table, read the Topos authority and research, create the local
  contract copy and change id. Gate: authority read, no Topos file modified.
- **P1 Core**: CDP client over local WebSocket, page/session, dedup queue, scheduler, `doctor`
  (reports `missing` with no browser). Local fixture HTTP server. Gate: fixture doctor passes, zero deps.
- **P2 Crawl + extract**: frontier with robots/depth/delay/retries, ordered extractor chain, schema
  validation, Craw-compatible dataset writer. Gate: two fixture crawls byte-identical.
- **P3 Human + record**: seeded RNG + virtual clock, both profiles, frame manifest + pure renderer,
  screencast wrapper, replay. Gate: bounded traces, deterministic frame replay, both modes tested.
- **P4 Surfaces**: CLI, agent descriptors, MCP server, craw adapter with verified manifest. Gate:
  shared ids, craw manifest validates through `../craw` discovery, deterministic agent test calls one
  MCP tool.
- **P5 Package**: `package.json` (empty `dependencies`, `exports` for core/crawl/extract/human/record/
  agent/mcp/craw-plugin, `bin: { kumo }`), README, `npm pack --dry-run`. Gate: clean dry-run.
- **P6 Verify**: full gate suite + mutation evidence; hand verbatim output to an independent reviewer.

## Success block

Assertions:
- `bun run check` and `bun run test:validate` (your local scripts) green with Kumo present.
- `<kumo>/package.json` declares an empty `dependencies` object and no Topos/craw import.
- `kumo scrape --fixture <site>` returns JSON-LD/schema records; two runs byte-identical.
- `kumo crawl --fixture <site> --headless` writes Craw-compatible `stream.jsonl` and `CONTEXT.json`.
- `kumo record --record frames` and `--record screencast` each produce replayable artifacts.
- `kumo record --live --video` writes an MP4 that `ffprobe` confirms against the capture. It is a
  non-deterministic capture of one run and needs the external `ffmpeg` program, which is not a dependency.
- `kumo interact --ghost` and `--humanize` each produce a bounded movement trace.
- `kumo mcp` exposes the agent tool ids; a deterministic test calls one successfully.
- The craw adapter's `manifest()` validates by loading through `../craw`.
- `npm pack --dry-run` from `<kumo>` lists only intended files with zero dependencies.
- No file under `../topos` or `../craw` was modified.

Evidence commands:
```sh
cd <kumo>
bun run check
bun run test:validate
bun run doctor --fixture tests/fixtures/site
npm pack --dry-run
cd ../topos && bun run validate   # read-only authority check
```

## Working rules

- Open a `change.*` id before each phase; state that phase's success block before starting.
- Cite the local contract copy and the `../topos` authority; keep research notes current before
  adapting a new idea.
- Add a deterministic fixture test per capability; prove a mutation trap (wrong expected output makes
  the test/validator fail and name the capability).
- Any add/rename/prune of tests cites a `change.*` id with a recorded reason and never weakens an
  assertion.
- Live-network and real-browser runs are opt-in/ignored; never in the default suite.
- Report verbatim gate output and the package dry-run to an independent reviewer for a verdict.
