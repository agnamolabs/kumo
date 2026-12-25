# Kumo docs — authoring sources

This directory holds the **hand-edited** sources of truth for Kumo's agent-readable structure. It is
modeled on Topos's spine/docs governance (`../topos/AGENTS.md`, read-only), adapted to Kumo's smaller,
zero-dependency package.

| File | Role |
|---|---|
| `registry.kumo.json` | Authority for stable `surface`, `node`, `tool` and `command` ids. |
| `PLAN.md` | Implementation and governance plan. |
| `objective.md` | What Kumo is and the constraints it must keep. |
| `questions.md` | Decisions already made, with their rationale. |
| `issues.md` | Known gaps; the `status` region is emitter-owned. |
| `todo.md` | Remaining work; the `status` region is emitter-owned. |
| `changelog.csv` | Append-only derivation key rows. |

## Editing rule

Edit a source here, then regenerate derived files:

```sh
bun run emit:write -- change.<approved-id>
bun run emit:check
```

Never hand-edit `spine/spine.json`, `spine/spine.yaml`, `oujiji-engine/spec.json` or
`oujiji-engine/out/*`. The full rule set lives in
[`contracts/derived-artifacts-contract.md`](../contracts/derived-artifacts-contract.md).
