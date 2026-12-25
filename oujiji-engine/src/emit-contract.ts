// Shared contract for Oujiji emitters. Governed by contracts/derived-artifacts-contract.md.
import type { FileMap } from "./types.ts";
import type { ValidationConfig } from "./validate.ts";

/** A pure derivation from authoring sources to derived repository files. */
export interface Emitter {
  id: string;
  title: string;
  inputs: string[];
  outputs: string[];
  invariants: string[];
  generate(files: FileMap, config?: ValidationConfig): Record<string, string>;
}

export interface EmitFilePlan {
  path: string;
  emitter: string;
  status: "unchanged" | "create" | "update";
  expected: string;
  actual?: string;
}

export interface EmitPlan {
  files: EmitFilePlan[];
  changed: number;
}

export type EmitMode = "check" | "write";

export interface EmitArgs {
  mode: EmitMode;
  root: string;
  change?: string;
}
