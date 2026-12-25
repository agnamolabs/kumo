# Kumo

`@agnamo/kumo` is a standalone, zero-runtime-dependency browser/UI testing pool. It crawls,
scrapes, interacts with human-like movement, runs headless by default, and records/replays sessions.

Kumo lives beside Topos and Craw at `../kumo`. It is **not** inside Topos, has **no runtime import**
of `@agnamo/craw` or Topos, and declares **no runtime dependencies**. Playwright, ghost-cursor,
playwright-humanize, Remotion, Firecrawl, Crawlee, Scrapling and Scrapezy were read as research only;
their ideas were reimplemented and attributed in comments. No reference package is installed.

## Relationship to Topos

`../topos/runbook/contracts/browser-pool-extension-contract.md` is the authority. A local copy lives
at `contracts/browser-pool-extension-contract.md` with a header naming the source of truth. Topos and
Craw are read-only during development; nothing under either sibling checkout is modified, and no
published Kumo file imports from them.

## Install and run

Package: `@agnamo/kumo`. Bun is the runtime.

```sh
# From npm (after publication)
npm install @agnamo/kumo

# From this directory; Bun is the runtime. No npm install is needed.
bun run kumo doctor --fixture tests/fixtures/site
bun run kumo scrape http://localhost:41737/ --fixture tests/fixtures/site
bun run kumo crawl http://localhost:41737/ --fixture tests/fixtures/site --headless --depth 2 --delay 0
bun run kumo interact http://localhost:41737/ --ghost --seed demo
bun run kumo interact http://localhost:41737/ --humanize --seed demo
bun run kumo record http://localhost:41737/ --record frames
bun run kumo record http://localhost:41737/ --record screencast
# A real video needs a browser on a CDP endpoint and the external ffmpeg program.
bun run kumo record http://localhost:41737/ --live --video --cdp http://127.0.0.1:9222
bun run kumo replay storage/record/frame-manifest.json
bun run kumo mcp --stdio
```

`--headed` opts out of the default headless mode. `--ghost` (movement geometry) and `--humanize`
(typing timing) are mutually exclusive and affect only input geometry/timing. `--seed` makes traces
reproducible. Fixture mode injects a fixed clock (`2020-01-01T00:00:00.000Z`) so repeated runs are
byte-identical; live runs are opt-in and may use the clock. There are no evasion claims.

`kumo record <url> --live --video` writes a real H.264 MP4. Frames come from the page through CDP
`Page.captureScreenshot`, the external `ffmpeg` program encodes them, and `ffprobe` must confirm the file
against what was captured. The file is a **non-deterministic capture of one run**: its manifest and the
command output say `"deterministic": false`, and another run records different frames. `ffmpeg` and
`ffprobe` are external programs, not dependencies, so `dependencies` and `devDependencies` stay empty;
`kumo doctor` reports whether ffmpeg was found and which version. `--fps`, `--duration` (at least 3000 ms and
30 frames) and `--ffmpeg <path>` set the capture. The command exits non-zero instead of writing a video when
navigation fails, when the first and last frames are identical, when a program is missing, or when `ffprobe`
disagrees with the capture. `--video` needs `--live`; without `--live`, `kumo record` still writes the
deterministic frame manifest, which is not a video.

## Surfaces

Every CLI command id is also an agent tool id and an MCP tool id:
`doctor`, `scrape`, `crawl`, `interact`, `record`, `replay`, `mcp`.

The MCP server speaks line-delimited JSON-RPC on stdin/stdout:
`tools/list`, `tools/call`, `resources/list`, `resources/read`. Tool state is never hidden between calls.

## Craw interoperability

`src/craw-plugin/plugin.ts` exports a default plugin object carrying `manifest`, `scrape`, `run` and
`doctor` hooks — a manifest-only module would make Craw register its base scrape instead. Discovery
uses the real fields `craw.plugins` in `package.json` and a module under `./plugins/`. Records use
the verified shape: `schemaVersion: 1`, sha256-derived 16-hex id, `terms: "public-page"`, ISO
`retrievedAt`, and `extractedBy` from `jsonld | embedded | rss | excerpt | firecrawl`.

Craw-compatible artifacts are written to:

```text
storage/datasets/default/stream.jsonl
storage/key_value_stores/default/CONTEXT.json
storage/key_value_stores/default/CARD.json
storage/key_value_stores/default/INPUT.json
```

## Package exports

`./core`, `./crawl`, `./extract`, `./human`, `./record`, `./agent`, `./mcp`, `./craw-plugin`.
`bin: { kumo }` points at `bin/kumo.ts`.

## Governance and derived artifacts

Three build-time directories live at the root, modeled on Topos's read-only governance layout:

| Path | Role |
|---|---|
| `docs/` | Hand-edited sources of truth, including `registry.kumo.json` (stable ids). |
| `spine/` | Derived canonical indexes (`spine.json`, `spine.yaml`) over the registry. |
| `oujiji-engine/` | Build-time scanners, validators and pure emitters; no runtime imports. |

Their rule set is `contracts/derived-artifacts-contract.md` under `change.kumo.oujiji-setup.1`.
Never hand-edit a derived file: change `docs/` and run `bun run emit:write -- change.<approved-id>`.

## Gates

```sh
bun run typecheck      # dev-only compiler lookup; adds no dependency
bun test               # deterministic bun:test suite, fixtures only
bun run test:validate  # reproduces the success block + mutation trap
bun run craw:validate  # loads the adapter through ../craw's real loader
bun run doctor --fixture tests/fixtures/site
bun run validate       # doc/spine/test validation
bun run oujiji         # scan + write oujiji-engine/out/*
bun run emit:check     # fail on derived-file drift
bun run check          # all of the above in sequence
npm pack --dry-run
```

Live network and real browser runs are opt-in and never part of the default suite. Generated
artifacts are produced by pure emitters, not hand-edited. Any change must open a `change.*` id under
`changes/`, record its success block, ship a deterministic test, and keep authority files untouched.

## Attribution

Kumo's own implementation is MIT licensed. No third-party source code is vendored. Research
references and their licenses: Playwright (Apache-2.0, NOTICE), ghost-cursor (MIT),
playwright-humanize (MIT), Crawlee (Apache-2.0), Scrapling (BSD-3-Clause), Craw (MIT), Scrapezy MCP
server (MIT), MDN docs (CC). Firecrawl core (AGPL-3.0) and Remotion (custom two-tier license) were
**not** copied; only documented behavior and data models were reimplemented. See `LICENSE` and the
research notes under `research/`.
