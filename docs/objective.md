# Kumo objective

`@agnamo/kumo` is a standalone, zero-runtime-dependency browser/UI testing pool. It crawls,
scrapes, interacts with human-like movement, runs headless by default and records/replays sessions.

## Non-negotiable constraints

1. **Zero runtime dependencies.** Research packages are never installed or imported; their ideas are
   reimplemented and attributed.
2. **Standalone.** No runtime import of `@agnamo/craw`, Topos, or any sibling checkout.
3. **Contract first.** Every change cites a contract and opens a `change.*` id with a success block.
4. **Determinism.** Default tests use fixtures only: no network, wall clock, `Math.random` or order
   dependence.
5. **Sources of truth win.** `docs/`, `contracts/`, `spine/` and the Topos authority beat comments,
   chat history and assumptions.
6. **Gates before done.** `bun run check`, `bun run test:validate`, `bun run emit:check`, and
   `npm pack --dry-run` must be green.
