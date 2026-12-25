# Kumo decisions already made

| Question | Decision |
|---|---|
| Codename / package | `Kumo` / `@agnamo/kumo`, sibling of Topos and Craw. |
| Movement profiles | Both `--ghost` and `--humanize`, mutually exclusive. |
| Recording modes | `--record frames` (deterministic) and `--record screencast` (native). |
| Headless | Default; `--headed` is the opt-in. |
| Determinism | `--seed` pairs with a profile; virtual clock and seeded RNG in fixtures. |
| Craw integration | Verified `CrawPlugin` endpoints reimplemented locally; no craw import. |
| Topos relationship | Read-only authority via `../topos`; no runtime or package dependency. |
| Governance layout | `docs/` sources, `spine/` derived indexes, `oujiji-engine/` build-time engine. |
| Engine naming | `oujiji-engine/` at the Kumo root (Topos model is `engine/oujiji/`). |

The first seven decisions are recorded in `HANDOFF.md`; the last two are introduced by
`change.kumo.oujiji-setup.1`.
