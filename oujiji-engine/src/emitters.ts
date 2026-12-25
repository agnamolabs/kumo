// Canonical emitter registry. Governed by contracts/derived-artifacts-contract.md.
import type { Emitter } from "./emit-contract.ts";
import { docsEmitter } from "./emit-docs.ts";
import { engineEmitter } from "./emit-engine.ts";
import { spineEmitter } from "./emit-spine.ts";

export const ALL_EMITTERS: Emitter[] = [
  docsEmitter,
  engineEmitter,
  spineEmitter,
];
