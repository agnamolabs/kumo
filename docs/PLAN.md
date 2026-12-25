# Kumo plan

Kumo is a standalone sibling of Topos and Craw. Topos and Craw are read-only authorities; nothing in
either checkout is modified, and no published Kumo file imports from them.

## Delivered phases

| Phase | Outcome |
|---|---|
| P0 Orient | Local contract copy, change ids, authority resolved to `../topos`. |
| P1 Core | CDP client, fixture server, dedupe queue, scheduler, `doctor`. |
| P2 Crawl + extract | Frontier, robots, depth, delay, retries, ordered extractor chain. |
| P3 Human + record | Seeded RNG, virtual clock, ghost/humanize profiles, frame and screencast recording. |
| P4 Surfaces | CLI, agent descriptors, MCP server, Craw-compatible plugin. |
| P5 Package | Zero dependencies, stable exports, clean `npm pack --dry-run`. |
| P6 Verify | Full gate suite, pinned golden hashes, independent reviewer handoff. |
| P7 Governance | This docs/spine/oujiji-engine structure (`change.kumo.oujiji-setup.1`). |

## Governance loop

discover → specify → implement → verify. Each phase opens a `change.*` id under `changes/`, cites a
contract, states a success block, and ships deterministic tests. Generated artifacts are produced by
pure emitters in `oujiji-engine/`; drift fails `bun run emit:check`.

## Boundaries

- `docs/` — hand-edited sources of truth.
- `spine/` — derived canonical indexes over `docs/registry.kumo.json`.
- `oujiji-engine/` — build-time scanners, validators and emitters.
- `src/`, `bin/`, `plugins/` — runtime code, never dependent on the engine.
