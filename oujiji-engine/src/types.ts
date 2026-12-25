// Oujiji: deterministic, agent-readable inventory of the Kumo codebase.
// Every record is sorted and free of wall-clock data so two runs on the same
// tree produce byte-identical artifacts.

export type FileMap = Record<string, string>;

export interface Located {
  file: string;
  line: number;
}

export interface FunctionRecord extends Located {
  id: string;
  name: string;
  exported: boolean;
  signature: string;
}

export interface FeatureRecord {
  id: string;
  title: string;
  group: string;
  source: string;
  capabilities: string[];
  permissions: string[];
  tests: string[];
}

export interface CommandRecord extends Located {
  id: string;
  source: string;
}

export interface DocRecord {
  path: string;
  title: string;
  lines: number;
  headings: string[];
  todo: number;
  links: string[];
}

export interface BlobRecord {
  path: string;
  format: "json" | "yaml" | "text";
  keys: string[];
  sources: string[];
  parseError?: string;
}

export interface TestRecord extends Located {
  id: string;
  suite: string;
  name: string;
  file: string;
}

export interface SuccessRecord {
  id: string;
  source: string;
  statement: string;
  file: string;
  line: number;
}

export interface GapRecord {
  kind: "untested-function" | "untested-feature" | "missing-doc" | "missing-blob";
  id: string;
  detail: string;
}

export interface Inventory {
  schema: 1;
  generator: "oujiji";
  project: "kumo";
  functions: FunctionRecord[];
  features: FeatureRecord[];
  commands: CommandRecord[];
  docs: DocRecord[];
  spine: BlobRecord[];
  tests: TestRecord[];
  definitionsOfSuccess: SuccessRecord[];
  gaps: GapRecord[];
  counts: Record<string, number>;
}

export interface ChangeRecord {
  kind: "added" | "removed" | "changed";
  domain: string;
  id: string;
  detail: string;
}

export interface CheckRecord {
  id: string;
  status: "pass" | "warn" | "fail";
  message: string;
  evidence: string[];
}

export interface ValidationReport {
  schema: 1;
  generator: "oujiji";
  ok: boolean;
  checks: CheckRecord[];
  counts: { pass: number; warn: number; fail: number };
}

export interface TestMatrixRow {
  id: string;
  kind: "function" | "feature" | "command";
  source: string;
  tests: string[];
  covered: boolean;
  /** planned = declared in the registry but not implemented yet; untested = shipped but unexercised. */
  status: "covered" | "untested" | "planned";
}
