// Oujiji validation: deterministic checks over Kumo docs, spine and tests.
import type { CheckRecord, FileMap, ValidationReport } from "./types.ts";
import { collectBlobs, collectDocs, collectTests } from "./scan.ts";
import { sortedKeys } from "./files.ts";

export interface ValidationConfig {
  docs: string[];
  spine: string[];
  registry: string;
  surfaces: string[];
  commands: string[];
  minTests: number;
}

export const DEFAULT_CONFIG: ValidationConfig = {
  docs: [
    "README.md",
    "HANDOFF.md",
    "VERIFICATION.md",
    "docs/README.md",
    "docs/PLAN.md",
    "docs/objective.md",
    "docs/questions.md",
    "docs/issues.md",
    "docs/todo.md",
    "docs/changelog.csv",
  ],
  spine: ["spine/spine.json", "spine/spine.yaml", "docs/registry.kumo.json"],
  registry: "docs/registry.kumo.json",
  surfaces: ["cli", "agent", "mcp", "craw-plugin"],
  commands: ["doctor", "scrape", "crawl", "interact", "record", "replay", "mcp"],
  minTests: 20,
};

export function mergeConfig(partial: Partial<ValidationConfig> = {}): ValidationConfig {
  return { ...DEFAULT_CONFIG, ...partial };
}

const has = (files: FileMap, path: string): string | undefined =>
  sortedKeys(files).find((file) => file.toLowerCase() === path.toLowerCase());

/** Collapse `.` and `..` segments so relative doc links resolve. */
function normalizePath(path: string): string {
  const parts: string[] = [];
  for (const segment of path.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") parts.pop();
    else parts.push(segment);
  }
  return parts.join("/");
}

/** Sibling authorities (`../topos`) are deliberately outside the Kumo tree. */
function isExternalLink(link: string): boolean {
  return /^(https?:|mailto:|#)/.test(link) || link.startsWith("../");
}

/** CLI entry points, scripts and ambient types are not shippable surfaces needing a companion test. */
function isNonShippable(path: string): boolean {
  return /\.d\.ts$/.test(path)
    || /(^|\/)cli\.ts$/.test(path)
    || /-cli\.ts$/.test(path)
    || path.startsWith("scripts/");
}

function check(id: string, status: CheckRecord["status"], message: string, evidence: string[] = []): CheckRecord {
  return { id, status, message, evidence: [...evidence].sort() };
}

/** Validate availability, parseability and cross-reference accuracy. */
export function validate(files: FileMap, config: ValidationConfig = DEFAULT_CONFIG): ValidationReport {
  const checks: CheckRecord[] = [];
  const docs = collectDocs(files);
  const spine = collectBlobs(files, "spine");
  const tests = collectTests(files);

  // --- docs ---
  for (const path of config.docs) {
    const found = has(files, path);
    const doc = found ? docs.find((item) => item.path === found) : undefined;
    if (!found || !doc) {
      checks.push(check(`doc.missing.${path}`, "fail", `Required document ${path} is missing`, found ? [found] : []));
    } else if (doc.lines < 3 || !doc.title) {
      checks.push(check(`doc.empty.${path}`, "warn", `Document ${path} is empty or has no title`, [path]));
    } else {
      checks.push(check(`doc.ok.${path}`, "pass", `${path}: ${doc.lines} lines, ${doc.headings.length} headings`, [path]));
    }
  }
  const brokenLinks: string[] = [];
  for (const doc of docs) {
    for (const link of doc.links) {
      if (!link || isExternalLink(link)) continue;
      const target = link.split("?")[0];
      const base = doc.path.split("/").slice(0, -1);
      const candidate = normalizePath([...base, target].join("/"));
      if (!has(files, candidate) && !has(files, target) && !sortedKeys(files).some((file) => file.endsWith(`/${target}`))) {
        brokenLinks.push(`${doc.path} -> ${link}`);
      }
    }
  }
  checks.push(brokenLinks.length
    ? check("docs.links", "warn", `${brokenLinks.length} relative doc link(s) unresolved`, brokenLinks)
    : check("docs.links", "pass", "All relative documentation links resolve"));

  // --- spine / registry ---
  const parseErrors = spine.filter((blob) => blob.parseError);
  for (const blob of parseErrors) {
    checks.push(check(`blob.parse.${blob.path}`, "fail", `Cannot parse ${blob.path}: ${blob.parseError}`, [blob.path]));
  }
  if (!parseErrors.length) checks.push(check("blobs.parse", "pass", "All spine blobs parse"));
  if (!spine.length) checks.push(check("spine.present", "fail", "No spine blobs found"));
  else checks.push(check("spine.present", "pass", `${spine.length} spine blob(s) found`, spine.map((blob) => blob.path)));
  for (const path of config.spine) {
    checks.push(has(files, path)
      ? check(`spine.file.${path}`, "pass", `${path} is present`, [path])
      : check(`spine.file.${path}`, "warn", `Spine file ${path} is missing`, []));
  }
  const registryExists = has(files, config.registry) !== undefined;
  checks.push(registryExists
    ? check("registry.present", "pass", `Registry ${config.registry} is present`, [config.registry])
    : check("registry.present", "fail", `Registry ${config.registry} is missing`, []));

  // Only derived spine indexes are checked here; the registry is the authority
  // and always contains the ids, so including it would make this check vacuous.
  const spineText = spine
    .filter((blob) => blob.path.startsWith("spine/"))
    .map((blob) => files[blob.path] || "")
    .join("\n");
  for (const id of config.surfaces) {
    checks.push(spineText.includes(id)
      ? check(`spine.surface.${id}`, "pass", `Surface ${id} is represented in spine`)
      : check(`spine.surface.${id}`, "warn", `Surface ${id} is not represented in spine`));
  }

  // --- tests / commands ---
  checks.push(tests.length >= config.minTests
    ? check("tests.count", "pass", `${tests.length} deterministic tests discovered`)
    : check("tests.count", "fail", `Only ${tests.length} tests found; expected at least ${config.minTests}`));
  const sources = sortedKeys(files).filter((file) =>
    /\.tsx?$/.test(file) && !/\.(test|spec)\./.test(file) && !isNonShippable(file),
  );
  const untested = sources.filter((file) => !sortedKeys(files).some((test) =>
    /\.(test|spec)\./.test(test) && files[test].includes(file.split("/").pop()!.replace(/\.tsx?$/, "")),
  ));
  checks.push(untested.length
    ? check("tests.coverage", "warn", `${untested.length} source file(s) have no direct test companion`, untested)
    : check("tests.coverage", "pass", "Every source file has a direct test companion"));
  for (const id of config.commands) {
    checks.push(sortedKeys(files).some((file) => /\.tsx?$/.test(file) && files[file].includes(`"${id}"`))
      ? check(`command.${id}`, "pass", `Command ${id} is declared and dispatched`)
      : check(`command.${id}`, "warn", `Command ${id} was not found in source`));
  }

  const counts = { pass: 0, warn: 0, fail: 0 };
  for (const item of checks) counts[item.status]++;
  return {
    schema: 1,
    generator: "oujiji",
    ok: counts.fail === 0,
    checks: checks.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    counts,
  };
}
