# Kumo verification evidence (P6 / change.kumo.p6.verify.1)

> Historical note: this evidence was captured before the package moved to `@agnamo/kumo`; the original `@luxdevnet/kumo` output is preserved verbatim below.

Package: `@luxdevnet/kumo@0.1.0`
Root: `Z:\luxdev\dev\003 Tier Three Projects\kumo`
Runtime: bun 1.4.4 (38afee6c8), node v26.13.0, npm 12.2.2
Date: 2026-11-22

## Success block under review

From `HANDOFF.md` (authority: `../topos/runbook/contracts/browser-pool-extension-contract.md`,
local copy `contracts/browser-pool-extension-contract.md`):

- `bun run check` and `bun run test:validate` green with Kumo present.
- `package.json` declares empty `dependencies` and no Topos/craw import.
- `kumo scrape --fixture <site>` returns JSON-LD/schema records; two runs byte-identical.
- `kumo crawl --fixture <site> --headless` writes Craw-compatible `stream.jsonl` and `CONTEXT.json`.
- `kumo record --record frames` and `--record screencast` produce replayable artifacts.
- `kumo interact --ghost` and `--humanize` produce bounded movement traces.
- `kumo mcp` exposes agent tool ids; a deterministic test calls one successfully.
- Craw adapter `manifest()` validates by loading through `../craw`.
- `npm pack --dry-run` lists only intended files with zero dependencies.
- No file under `../topos` or `../craw` was modified by Kumo work.
- Mutation trap: a wrong expected output fails and names the capability.

## Gate 1 — `bun run check` (exit 0)

```text
$ bun run check
$ bun run typecheck && bun run test && bun run test:validate && bun run craw:validate && bun run doctor --fixture tests/fixtures/site
$ bun scripts/typecheck.ts
$ bun test tests
bun test v1.4.4 (38afee6c8)

 73 pass
 0 fail
 417 expect() calls
Ran 73 tests across 8 files. [246.00ms]
$ bun scripts/validate.ts
[pass] package.dependencies: dependencies={}
[pass] package.exports: exports=.,./agent,./core,./craw-plugin,./crawl,./extract,./human,./mcp,./record
[pass] package.bin: bin.kumo=./bin/kumo.ts
[pass] package.scripts: all required gates declared
[pass] package.no-runtime-imports: offenders=none
[pass] contract.authority: local copy embeds the read-only authority verbatim and names it
[pass] ids.agent: agent ids=doctor,scrape,crawl,interact,record,replay,mcp
[pass] ids.descriptors: descriptor ids=crawl,doctor,interact,mcp,record,replay,scrape
[pass] ids.mcp: mcp ids=doctor,scrape,crawl,interact,record,replay,mcp
[pass] scrape.jsonld: fixture scrape returns JSON-LD record
[pass] scrape.determinism: two scrape runs are byte-identical
[pass] scrape.artifact: scrape stream.jsonl is stable and Craw-shaped
[pass] mutation.scrape: scrape sha256 9e88539fd5bc694ceffabb4d318c0fe0f7ac6b61a6388a1d9ecb79a0ece6830b (expected 9e88539fd5bc694ceffabb4d318c0fe0f7ac6b61a6388a1d9ecb79a0ece6830b)
[pass] crawl.determinism: two fixture crawls are byte-identical
[pass] crawl.context: CONTEXT.json written and stable
[pass] mutation.crawl: crawl sha256 b11b650954f03d003f0e00a015e764e4886d3795227450c5a5634665f21a0a02 (expected b11b650954f03d003f0e00a015e764e4886d3795227450c5a5634665f21a0a02)
[pass] record.frames: frames artifact written at storage/record/frame-manifest.json
[pass] replay.frames: frames artifact is replayable
[pass] mutation.record-frames: record-frames sha256 3849e1d53dacb8d003c9ad095dd7d8cf54dd5bb467b541c81be2deb08a331bd1 (expected 3849e1d53dacb8d003c9ad095dd7d8cf54dd5bb467b541c81be2deb08a331bd1)
[pass] record.screencast: screencast artifact written at storage/record/screencast.manifest.json
[pass] replay.screencast: screencast artifact is replayable
[pass] mutation.record-screencast: record-screencast sha256 8c7cbf85cca02db880610abaedacfeecdc2465e89fed8aa5fa992dd977eb529e (expected 8c7cbf85cca02db880610abaedacfeecdc2465e89fed8aa5fa992dd977eb529e)
[pass] interact.ghost: ghost trace has 152 bounded events
[pass] mutation.interact-ghost: interact-ghost sha256 7596bf89394a11ed2694c26e8cdcd710ab4857e12b9ba6e0d9610a7b13975efb (expected 7596bf89394a11ed2694c26e8cdcd710ab4857e12b9ba6e0d9610a7b13975efb)
[pass] interact.humanize: humanize trace has 16 bounded events
[pass] mutation.interact-humanize: interact-humanize sha256 c8288f11ade25c6c6dab4b19c8c8fb69949423fbdf47b98802ad327843c17633 (expected c8288f11ade25c6c6dab4b19c8c8fb69949423fbdf47b98802ad327843c17633)
[pass] mcp.call: deterministic MCP tools/call scrape succeeded
[pass] craw.manifest: id=kumo; hooks=scrape/run/doctor
[pass] fixture.fixed-clock: retrievedAt=2020-01-01T00:00:00.000Z
29 passed, 0 failed
$ bun scripts/craw-validate.ts
[pass] craw.discovery: discoverPlugins found brightdata, craw, firecrawl, kumo
[pass] craw.manifest: required fields present; id=kumo; endpoints=scrape,run,doctor
[pass] craw.npm-name: npmName=@luxdevnet/kumo
[pass] craw.hooks: default plugin object carries scrape/run/doctor hooks (not manifest-only)
[pass] craw.records: one JSON-LD PageRecord with 16-hex id and fixed timestamp; errors=0
craw adapter validated through ../craw real discovery fields
$ bun bin/kumo.ts doctor --fixture tests/fixtures/site
[pass] package: zero runtime dependencies
[pass] contract: local contract copy present; authority ../topos is read-only
[pass] fixture: fixture site found at tests/fixtures/site
[pass] storage: output paths resolve under storage/ (no write performed by doctor)
[missing] browser: no browser at http://127.0.0.1:9222 (ECONNREFUSED: Unable to connect. Is the computer able to access the url?)
[pass] craw: sibling craw checkout available read-only
```

`[missing] browser` is informational by contract; `doctorExitCode` only fails on `fail`.
Exit code: 0.

## Gate 2 — `bun run test:validate` (exit 0)

Same 29 `[pass]` lines as Gate 1 from `$ bun scripts/validate.ts`, ending with:

```text
29 passed, 0 failed
$ bun scripts/validate.ts
[exit 0]
```

## Gate 3 — `bun run doctor --fixture tests/fixtures/site` (exit 0)

```text
$ bun run doctor --fixture tests/fixtures/site
[pass] package: zero runtime dependencies
[pass] contract: local contract copy present; authority ../topos is read-only
[pass] fixture: fixture site found at tests/fixtures/site
[pass] storage: output paths resolve under storage/ (no write performed by doctor)
[missing] browser: no browser at http://127.0.0.1:9222 (ECONNREFUSED: Unable to connect. Is the computer able to access the url?)
[pass] craw: sibling craw checkout available read-only

$ bun bin/kumo.ts doctor --fixture tests/fixtures/site
[exit 0]
```

## Gate 4 — `npm pack --dry-run` (exit 0)

```text
$ npm pack --dry-run
luxdevnet-kumo-0.1.0.tgz

npm notice
npm notice package: @luxdevnet/kumo@0.1.0
npm notice Tarball Contents
npm notice 2.0kB LICENSE
npm notice 4.5kB README.md
npm notice 101B bin/kumo.ts
npm notice 7.7kB contracts/browser-pool-extension-contract.md
npm notice 1.5kB package.json
npm notice 183B plugins/kumo.ts
npm notice 28B src/agent/index.ts
npm notice 4.5kB src/agent/tools.ts
npm notice 11.6kB src/cli/index.ts
npm notice 3.8kB src/cli/parse.ts
npm notice 4.3kB src/core/browser.ts
npm notice 2.8kB src/core/doctor.ts
npm notice 3.1kB src/core/fixture.ts
npm notice 3.5kB src/core/hash.ts
npm notice 287B src/core/index.ts
npm notice 727B src/core/json.ts
npm notice 2.9kB src/core/output.ts
npm notice 2.5kB src/core/page.ts
npm notice 2.1kB src/core/queue.ts
npm notice 1.8kB src/core/scheduler.ts
npm notice 2.7kB src/core/types.ts
npm notice 68B src/craw-plugin/index.ts
npm notice 4.8kB src/craw-plugin/plugin.ts
npm notice 1.8kB src/crawl/canonical.ts
npm notice 3.6kB src/crawl/discovery.ts
npm notice 8.3kB src/crawl/engine.ts
npm notice 3.2kB src/crawl/frontier.ts
npm notice 585B src/crawl/index.ts
npm notice 3.4kB src/crawl/robots.ts
npm notice 6.1kB src/extract/adaptive.ts
npm notice 15.3kB src/extract/chain.ts
npm notice 8.4kB src/extract/html.ts
npm notice 585B src/extract/index.ts
npm notice 6.9kB src/extract/markdown.ts
npm notice 2.2kB src/extract/schema.ts
npm notice 894B src/human/clock.ts
npm notice 7.6kB src/human/geometry.ts
npm notice 216B src/human/index.ts
npm notice 12.6kB src/human/profiles.ts
npm notice 2.6kB src/human/rng.ts
npm notice 1.1kB src/human/trace.ts
npm notice 278B src/index.ts
npm notice 29B src/mcp/index.ts
npm notice 3.8kB src/mcp/server.ts
npm notice 759B src/record/index.ts
npm notice 7.9kB src/record/manifest.ts
npm notice 6.3kB src/record/renderer.ts
npm notice 994B src/record/replay.ts
npm notice 5.7kB src/record/screencast.ts
npm notice Tarball Details
npm notice name: @luxdevnet/kumo
npm notice version: 0.1.0
npm notice filename: luxdevnet-kumo-0.1.0.tgz
npm notice package size: 54.2 kB
npm notice unpacked size: 178.6 kB
npm notice shasum: b6f8f0b9143cdfeccb61f3a6568cdff610adf3cf
npm notice integrity: sha512-kTd6g1QSgC/E+[...]eVD6LD7xr2k1A==
npm notice total files: 49
npm notice
```

49 files: LICENSE, README.md, bin/, contracts/, package.json, plugins/ and src/** only.
No tests, fixtures, storage, changes, scripts, types or sibling-repo files are packed.

## Gate 5 — mutation trap (expected exit 1)

```text
$ bun scripts/validate.ts --mutation-trap scrape
...
28 passed, 1 failed

[fail] mutation.scrape: scrape sha256 9e88539fd5bc694ceffabb4d318c0fe0f7ac6b61a6388a1d9ecb79a0ece6830b (expected 9e88539fd5bc694ceffabb4d318c0fe0f7ac6b61a6388a1d9ecb79a0ece6830b-mutated)

[exit 1]
```

`tests/validate.test.ts` also asserts independent traps for `record-frames` and `interact-ghost`.

## Gate 6 — read-only authority check (exit 0)

```text
$ cd ../topos && bun run validate
validate: 33 pass / 0 warn / 0 fail
$ bun engine/oujiji/src/validate-cli.ts
[exit 0]
report sha256 before=a5e7d66f8854d7cd01c9b90893ced061167cd9907460a7488a7463fdbc886246 after=a5e7d66f8854d7cd01c9b90893ced061167cd9907460a7488a7463fdbc886246 restored=a5e7d66f8854d7cd01c9b90893ced061167cd9907460a7488a7463fdbc886246
[pass] ../topos generated report restored byte-for-byte; no lasting change
```

Topos `validate` writes only `engine/oujiji/out/validation.json`. Its content hash was identical
before and after the run; the file was snapshotted and restored unconditionally.

`git -C ../craw status --short` produced no output (clean).
`git -C ../topos status --short` still shows the pre-existing Topos work list (DESIGN.md, README.md,
bun.lock, engine/, extensions/, runbook/, etc.) and no Kumo-authored change. Authority contract hash:
`FF883EDB96EE9B1D66D87FC838C65C2B2033D42AE5650DAA829411FA2698B657`.

Observation: `src/assets/design/registry.json` under `../topos` acquired an unrelated edit
(bookmarksbar `visible: false`, new `shell.bookmarksbar.toggle` Ctrl+Alt+M binding) at 13:35:51
during the verification window. No Kumo command writes to `../topos`: `readRepo()` is read-only,
`validate.ts` has no write calls, and Kumo's validator reads only the contract file there. This is an
external concurrent Topos edit, not part of Kumo work.

## CLI smoke evidence (fixture mode)

```text
$ bun run kumo scrape http://localhost:41737/ --fixture tests/fixtures/site
{"errors":[],"outputs":{...},"provenance":["jsonld","@type=Product"],"records":[{"extractedBy":"jsonld","id":"b06b1f2f9f25c6d4","kind":"Product","retrievedAt":"2020-01-01T00:00:00.000Z","schemaVersion":1,"terms":"public-page","title":"Kumo Fixture Home","url":"http://localhost:41737/"}],"schemaErrors":[],"source":"jsonld"}
```

Also exercised successfully: `crawl` (multiple records, same dataset artifacts),
`interact --ghost --seed demo` (152 bounded events), `interact --humanize --seed demo`
(16 bounded events), `record --record frames`, `record --record screencast`, `replay`, and
`mcp --stdio` (tools/list + tools/call over line-delimited JSON-RPC).

## Reviewer verdict

**Verdict: PASS WITH WARNINGS** (recommendation: `pass`; 0 blocking, 2 warning findings)

Reviewer: independent NoPilot Critic Agent (`acceptance` phase, iteration 1). Sub-skills
`critic/framework.md` and `critic/acceptance.md` were loaded before review. No artifact file was
modified; only this placeholder was replaced. Complexity assessed as **complex** (cross-module,
multi-artifact success block, 7 change ids, sibling-repo read-only boundary); self-fix cap 7–10 was
not exercised because no block-severity finding exists. Trend evaluation: not applicable.

### Independent re-verification (all commands run from `<kumo>`)

| Command | Result | Matches evidence |
|---|---|---|
| `bun run check` | exit 0; typecheck clean; `bun test tests` 73 pass / 0 fail / 417 expect across 8 files; `test:validate` 29 pass / 0 fail; craw:validate 5 pass; doctor 5 pass + 1 informational `missing` | Yes (493ms here vs 246ms recorded — non-material) |
| `bun run test:validate` | 29 pass, 0 fail | Yes |
| `bun run doctor --fixture tests/fixtures/site` | exit 0; `[missing] browser` only | Yes |
| `npm pack --dry-run` | exit 0; 49 files, shasum `b6f8f0b9…`, zero dependencies; no tests/fixtures/storage/changes/scripts/sibling files | Yes |
| `bun test tests` twice | 73/0/417 both runs (370ms, 251ms) | Confirms determinism |
| `bun scripts/validate.ts --mutation-trap scrape` | exit 1; `28 passed, 1 failed`; `[fail] mutation.scrape …` | Yes (Gate 5) |
| `mcp --stdio` with a `tools/list` line | returned exactly doctor,scrape,crawl,interact,record,replay,mcp with successAssertion fields | Confirms CLI smoke claim |
| regenerate scrape to temp dir vs committed `storage/**` | `stream.jsonl` and `CONTEXT.json` SHA-256 identical | Confirms emitted, not hand-edited |

Source scan: `src/`, `bin/`, `plugins/` contain no import of `@agnamo/craw`, `../craw` or `../topos`;
no `Math.random` calls; `Date.now()` appears only as the screencast clock fallback
(`src/record/screencast.ts:81`) and live `fetch` only in opt-in branches (`src/cli/index.ts:35-42`,
`src/craw-plugin/plugin.ts:47-49`, `src/core/browser.ts:73-99`). Default tests always inject fixture
fetch and a fixed clock. `file://` is rejected (`tests/crawl.test.ts:109-118`,
`tests/craw-plugin.test.ts:45-51`). All 7 change ids (P0–P6) exist and each states a success block.

### Scenario walkthrough (success block traced through code, not just tests)

- scrape → `runScrapeCommand` (`src/cli/index.ts:63-81`) → JSON-LD chain → Craw-shaped artifacts. PASS.
- crawl → `runCrawlCommand` (`src/cli/index.ts:83-106`) with injected virtual clock; two runs byte-identical. PASS.
- record/replay → `src/cli/index.ts:132-189`; `tests/record.test.ts:49-154` proves pure `renderFrame`, byte-stable manifest and replay with `globalThis.fetch` sabotage guard. PASS.
- ghost/humanize → `buildTrace` (`src/cli/index.ts:108-121`); `tests/human.test.ts:24-205` proves seed determinism, 512-event cap, overshoot, click choreography and typing mistakes/pauses. PASS.
- MCP → in-memory `tools/list`+`tools/call` (`tests/surfaces.test.ts:36-63`) and real stdio check above. PASS.
- craw adapter → default plugin object with hooks (`src/craw-plugin/plugin.ts:135-137`); real craw discovery via `scripts/craw-validate.ts:44-63`. PASS.
- ids → one shared `TOOL_IDS` set across CLI/agent/MCP, exactly the 7 required ids. PASS.

### Findings

W1 — warning, confidence: high — `bun run check` is not self-contained.
`scripts/typecheck.ts:4-7,17-22` selects `../topos/node_modules/typescript/bin/tsc`, and
`scripts/craw-validate.ts:44` imports `../../craw/src/plugin.ts`. Without either sibling checkout,
`check` fails even though the published tarball has zero dependencies and excludes `scripts/`.
Proof: those two files; README.md:71 already documents the dev-only compiler lookup. Impact:
portability caveat only; no success-block assertion requires `check` to run without siblings.
ai_bias_flags: [].

W2 — warning, confidence: medium — mutation-trap expected hashes are computed from current output at
runtime, not pinned. `scripts/validate.ts:34-38` sets `expected = digest` in normal mode and
`digest + "-mutated"` only when `--mutation-trap <capability>` is passed, so `[pass] mutation.*` lines
always pass and do not prove output equals the hash printed there. Proof: `bun scripts/validate.ts`
versus `--mutation-trap scrape` above. The trap still satisfies HANDOFF.md:213 ("a wrong expected
output makes the validator fail and name the capability"), and byte-identical determinism is
independently proven by two-run comparisons (`scripts/validate.ts:75-91`,
`tests/record.test.ts:50-56,101-117`), so acceptance is not weakened. Pinning golden hashes would
strengthen the evidence. ai_bias_flags: [optimistic_assessment, self_approval_bias].

### Registry.json observation (decided, not a finding)

`../topos/src/assets/design/registry.json` is modified in `git -C ../topos status --short` and its
mtime is 2026-11-22 13:35:51, matching VERIFICATION.md:219-223. No Kumo code writes to any sibling
path: all `Bun.write` calls target temp dirs or Kumo-owned `outDir` (`src/cli/index.ts:149-172`,
`src/core/output.ts:44-87`, `tests/core.test.ts:76-77`), and the validator only reads the authority
contract (`scripts/validate.ts:62`). `git -C ../craw status --short` is empty and the authority
contract hash is unchanged at
`FF883EDB96EE9B1D66D87FC838C65C2B2033D42AE5650DAA829411FA2698B657`. The external edit therefore does
**not** undermine the "no authority edits by Kumo" assertion; VERIFICATION.md already discloses it.

### Not independently re-run

`cd ../topos && bun run validate` (Gate 6) was intentionally skipped to avoid touching the sibling
repo without a byte-for-byte snapshot/restore; the recorded evidence at VERIFICATION.md:200-217 was
relied on.

`global_coherence_check: {}` ( Supervisor completes ).

## Self-fix iteration 2 — critic W2 (change.kumo.p6.selffix.1)

Critic iteration 1 was PASS WITH WARNINGS with no blockers. W1 (dev toolchain needs sibling
checkouts) is inherent to the zero-dependency constraint and is documented in README.md; no code
change was made. W2 was fixed: `scripts/validate.ts` now compares each digest against a pinned
`GOLDEN_HASHES` constant instead of deriving the expected value from the run under test.

```text
$ bun run check
$ bun run typecheck && bun run test && bun run test:validate && bun run craw:validate && bun run doctor --fixture tests/fixtures/site
$ bun scripts/typecheck.ts
$ bun test tests
bun test v1.4.4 (38afee6c8)

 73 pass
 0 fail
 417 expect() calls
Ran 73 tests across 8 files. [257.00ms]
$ bun scripts/validate.ts
...
[pass] mutation.scrape: scrape sha256 9e88539fd5bc694ceffabb4d318c0fe0f7ac6b61a6388a1d9ecb79a0ece6830b (expected 9e88539fd5bc694ceffabb4d318c0fe0f7ac6b61a6388a1d9ecb79a0ece6830b)
[pass] mutation.crawl: crawl sha256 b11b650954f03d003f0e00a015e764e4886d3795227450c5a5634665f21a0a02 (expected b11b650954f03d003f0e00a015e764e4886d3795227450c5a5634665f21a0a02)
[pass] mutation.record-frames: record-frames sha256 3849e1d53dacb8d003c9ad095dd7d8cf54dd5bb467b541c81be2deb08a331bd1 (expected 3849e1d53dacb8d003c9ad095dd7d8cf54dd5bb467b541c81be2deb08a331bd1)
[pass] mutation.record-screencast: record-screencast sha256 8c7cbf85cca02db880610abaedacfeecdc2465e89fed8aa5fa992dd977eb529e (expected 8c7cbf85cca02db880610abaedacfeecdc2465e89fed8aa5fa992dd977eb529e)
[pass] mutation.interact-ghost: interact-ghost sha256 7596bf89394a11ed2694c26e8cdcd710ab4857e12b9ba6e0d9610a7b13975efb (expected 7596bf89394a11ed2694c26e8cdcd710ab4857e12b9ba6e0d9610a7b13975efb)
[pass] mutation.interact-humanize: interact-humanize sha256 c8288f11ade25c6c6dab4b19c8c8fb69949423fbdf47b98802ad327843c17633 (expected c8288f11ade25c6c6dab4b19c8c8fb69949423fbdf47b98802ad327843c17633)
29 passed, 0 failed
$ bun scripts/craw-validate.ts
[pass] craw.discovery: discoverPlugins found brightdata, craw, firecrawl, kumo
[pass] craw.manifest: required fields present; id=kumo; endpoints=scrape,run,doctor
[pass] craw.npm-name: npmName=@luxdevnet/kumo
[pass] craw.hooks: default plugin object carries scrape/run/doctor hooks (not manifest-only)
[pass] craw.records: one JSON-LD PageRecord with 16-hex id and fixed timestamp; errors=0
craw adapter validated through ../craw real discovery fields
$ bun bin/kumo.ts doctor --fixture tests/fixtures/site
[pass] package: zero runtime dependencies
[pass] contract: local contract copy present; authority ../topos is read-only
[pass] fixture: fixture site found at tests/fixtures/site
[pass] storage: output paths resolve under storage/ (no write performed by doctor)
[missing] browser: no browser at http://127.0.0.1:9222 (ECONNREFUSED: Unable to connect. Is the computer able to access the url?)
[pass] craw: sibling craw checkout available read-only

$ bun scripts/validate.ts --mutation-trap scrape
...
28 passed, 1 failed

[fail] mutation.scrape: scrape sha256 9e88539fd5bc694ceffabb4d318c0fe0f7ac6b61a6388a1d9ecb79a0ece6830b (expected 9e88539fd5bc694ceffabb4d318c0fe0f7ac6b61a6388a1d9ecb79a0ece6830b-mutated)

Exit code: 1
```

### Fresh critic verdict (iteration 2)

**Iteration-2 verdict: PASS WITH WARNINGS** (recommendation: `pass`; 0 block, 1 warning; `passed: true`, `block_count: 0`, `warn_count: 1`).

Reviewer: fresh independent NoPilot Critic Agent (`acceptance` phase, iteration 2). Sub-skills
`critic/framework.md` and `critic/acceptance.md` were loaded before review. Only this pending line
was replaced; no other file was modified. Complexity: **complex**; self-fix cap 7–10 not exercised
(no block). Trend evaluation: not applicable (converged — W2 closed, W1 accepted).

**W2 — RESOLVED (independently verified).** `scripts/validate.ts:33-40` pins six literal SHA-256
constants in `GOLDEN_HASHES`; `:42,51-55` uses `GOLDEN_HASHES[capability]` as `expected` and compares
`digest === expected`. The expected value is no longer derived from the observed digest, so the check
is not tautological: a legitimate emitter change would now fail with a mismatched digest. Normal
`bun scripts/validate.ts` prints exactly six `[pass] mutation.*` lines whose `expected` value equals
the corresponding pinned constant byte-for-byte: scrape `9e88539f…6830b`, crawl `b11b6509…0a02`,
record-frames `3849e1d5…3bd1`, record-screencast `8c7cbf85…529e`, interact-ghost `7596bf89…75efb`,
interact-humanize `c8288f11…7633`. `bun scripts/validate.ts --mutation-trap scrape` exits 1 with
`28 passed, 1 failed` and `[fail] mutation.scrape: … (expected 9e88539f…6830b-mutated)`; the
`-mutated` suffix is built from the pinned constant while the digest stays unchanged, which is direct
proof the expected side is independent of the run under test. `tests/validate.test.ts:14-26` also
traps record-frames and interact-ghost independently.

**W2 challenge — no residual tautology, no pinning regression.** Hashed inputs contain no
machine-specific data: `src/core/fixture.ts:8-13` hardcodes `http://localhost:41737/`;
`src/core/output.ts:34-41` returns only relative dataset paths; the record manifest on disk contains
only the fixed fixture URL and relative composition; `interact` hashes a seeded virtual-clock trace
with fixed seed `validate-seed`; `src/extract/markdown.ts:171` normalizes CRLF and `chain.ts:93`
collapses whitespace. No absolute temp path (the validator's `tempRoot` at `scripts/validate.ts:25`)
appears in any hashed value, so pinning does not tie the hashes to this checkout or OS. The code
comment at `:27-32` correctly requires a new `change.*` id for intentional emitter changes.

**W1 — STILL OPEN, ACCEPTED (warning, high confidence).** `bun run check` still depends on sibling
checkouts (`scripts/typecheck.ts` uses `../topos/node_modules/typescript/bin/tsc`;
`scripts/craw-validate.ts` imports `../../craw/src/plugin.ts`). Accepted as inherent to the
zero-dependency design and documented in README.md; no success-block assertion requires `check` to
run without siblings. Not a blocker; carried forward from iteration 1. ai_bias_flags: [].

**Iteration-2 evidence (all from `<kumo>`):** `bun run check` exit 0 (73 pass / 0 fail / 417 expect
across 8 files; 29 validator pass / 0 fail; 5 craw-validate pass; doctor 5 pass plus 1 informational
`missing` browser); `bun run test:validate` 29 pass / 0 fail; `bun run doctor --fixture
tests/fixtures/site` exit 0; `npm pack --dry-run` exit 0 (49 files, shasum
`b6f8f0b9143cdfeccb61f3a6568cdff610adf3cf`, zero deps, no tests/fixtures/storage/changes/scripts/
sibling files, no tgz written); `bun test tests` twice → 73/0/417 both runs (243ms, 321ms) —
deterministic. Mutation trap as above. `git -C ../craw status --short` empty both before and after
the gate run; authority contract SHA-256
`FF883EDB96EE9B1D66D87FC838C65C2B2033D42AE5650DAA829411FA2698B657` unchanged; the pre-existing
`../topos` work list and `src/assets/design/registry.json` mtime 13:35:51 are unchanged — no new
authority edit. Gate 6 (`cd ../topos && bun run validate`) intentionally not re-run per contract;
recorded evidence at lines 200–217 relied on.

**Non-finding observation:** `--mutation-trap <unknown>` is not a registered capability and silently
passes; out of scope (the contract only requires a wrong expected output for a known capability to
fail and name it) and the behavior predates this fix.

**Final: PASS WITH WARNINGS — 0 blocks, 1 warning (W1).** `global_coherence_check: {}`
( Supervisor completes ).

## Video capture (change.kumo.video.1)

`kumo record <url> --live --video` records a real page. Frames are real page pixels taken through CDP
`Page.captureScreenshot`, the external `ffmpeg` program encodes them as an H.264 MP4, and `ffprobe` then
has to confirm the file against what was captured. The file is a **non-deterministic capture of one run**:
its manifest and the command output say `"deterministic": false`, and another run records different frames.

`ffmpeg` and `ffprobe` are external programs, not dependencies. `dependencies` and `devDependencies` in
`package.json` stay empty. The programs are found through `--ffmpeg <path>` or on `PATH`, and
`kumo doctor` reports whether ffmpeg was found and which version.

The command produces no video, and exits non-zero, when navigation to the URL fails, when the first and
last frames are identical, when ffmpeg or ffprobe is missing, or when ffprobe disagrees with the capture.
`--video` without `--live` is refused on the command line, in the agent executor and in MCP. Without
`--live`, `kumo record` still writes its deterministic frame manifest and is not a video.

### What was run

- One real capture of the Topos production build at `http://127.0.0.1:4174/`, in headless Edge. `ffprobe`
  reported h264, 1280x720, 10/1, 41 frames, duration 4.100000, size 21602. The first frame shows the new
  tab; the last frame shows the address bar with text typed through CDP input events. The video and its
  evidence are kept in the Topos repository as `docs/release/kumo-session-after-polish.mp4` and
  `docs/release/kumo-video-after-polish.json`. SHA-256 of the MP4:
  `28a4b5f50a336652ee03025d8a13dc4e38ee28fdf5410424a2e2c54294c9b94f`.
- A real refusal against a closed port: exit 2 with
  `navigation to http://127.0.0.1:4999/ failed: net::ERR_CONNECTION_REFUSED; refusing to encode an error page as a video`.
- `bun test tests/video.test.ts`: 32 pass / 0 fail. No test starts a real process. Each refusal was also
  watched failing with its guard switched off in the source: navigation, identical first and last frame,
  ffmpeg missing, ffprobe missing, ffprobe failing, and the executor rule that `--video` needs `--live`.
- `bun run validate`: 29 pass / 1 warn / 0 fail. `bun run emit:check`: pass.

### What was not run, or did not pass

- `bun run test` in the repair staging copy exits 1. Three tests in `tests/validate.test.ts` fail because
  `scripts/validate.ts` reads `../topos/runbook/contracts/browser-pool-extension-contract.md` and the staging
  copy has no sibling directory named `topos`. `bun run test:validate` exits 1 for the same reason. These
  tests were not re-run in a layout where that path exists.
- No gate in the staging copy reaches the golden-hash checks in `scripts/validate.ts`. Measured directly,
  `record-frames` matches its pinned value. `record-screencast` does not: the artifact hashes to
  `b6a24bb2a0a1d4aaadc827434176014c0d09be6f0415513f1b7815587d085916`, against the pinned
  `8c7cbf85cca02db880610abaedacfeecdc2465e89fed8aa5fa992dd977eb529e`. The same value is produced at the
  baseline commit `9efea66` and at HEAD, so change.kumo.video.1 neither caused nor fixed it. It is an older
  defect in Kumo and it is not fixed here.
- `bun run typecheck` exits 1 in the staging copy because `scripts/typecheck.ts` finds no TypeScript compiler
  there. The same compile, run with a compiler from another checkout, exits 0.
- No video was captured from the Tauri desktop shell, only from the Vite build in a browser tab.
