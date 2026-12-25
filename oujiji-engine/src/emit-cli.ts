// Oujiji emitter CLI: derive repository artifacts from authoring sources.
//   bun run emit:check                       -> check (CI gate)
//   bun run emit:write -- change.<approved>  -> write derived files
import { readRepo, resolvePath } from "./files.ts";
import { GENERATED_MARKER, buildEmitPlan, hasGeneratedMarker, renderEmitPlan } from "./emit.ts";
import { ALL_EMITTERS } from "./emitters.ts";
import { mergeConfig } from "./validate.ts";

const ENGINE = resolvePath(import.meta.dir, "..");
const ROOT = resolvePath(ENGINE, "..");
const argv = process.argv.slice(2);

const rootFlag = argv.indexOf("--root");
const repoRoot = rootFlag >= 0 ? resolvePath(argv[rootFlag + 1] ?? ROOT) : ROOT;
const writeMode = argv.includes("--write");
const changeFlag = argv.indexOf("--change");
const change = changeFlag >= 0 ? argv[changeFlag + 1] : undefined;
const checksOnly = !writeMode || argv.includes("--check");

if (writeMode && (!change || !/^change\.[a-z0-9][a-z0-9._-]*$/i.test(change))) {
  console.error("emit: --write requires an approved change id, e.g. --change change.kumo.oujiji-setup.1");
  process.exit(2);
}

const config = mergeConfig(JSON.parse(await Bun.file(resolvePath(ENGINE, "config.json")).text()));
const files = await readRepo(repoRoot);
const plan = buildEmitPlan(files, config, ALL_EMITTERS);

// Generated JSON/YAML must self-identify. Human-authored markdown and CSV are
// intentionally excluded: they keep their narrative and use fenced regions.
const markerRequired = (path: string): boolean => /\.(json|ya?ml)$/.test(path);
const missingMarkers = plan.files
  .filter((row) => markerRequired(row.path) && !hasGeneratedMarker(row.expected))
  .map((row) => row.path);

if (missingMarkers.length) {
  console.error(`emit: missing "${GENERATED_MARKER}" marker in: ${missingMarkers.join(", ")}`);
  process.exit(1);
}

const preview = (expected: string, actual?: string): string[] => {
  if (actual === undefined) return ["    (file missing)"];
  const expectedLines = expected.split("\n");
  const actualLines = actual.split("\n");
  const rows: string[] = [];
  for (let i = 0; i < Math.max(expectedLines.length, actualLines.length) && rows.length < 6; i++) {
    if (expectedLines[i] !== actualLines[i]) {
      rows.push(`    line ${i + 1}: expected ${JSON.stringify(expectedLines[i] ?? "<eof>")} actual ${JSON.stringify(actualLines[i] ?? "<eof>")}`);
    }
  }
  return rows.length ? rows : ["    (bytes differ)"];
};

console.log(renderEmitPlan(plan));

if (checksOnly) {
  if (plan.changed) {
    for (const row of plan.files.filter((item) => item.status !== "unchanged")) {
      console.log(`  ${row.path}:`);
      for (const line of preview(row.expected, row.actual)) console.log(line);
    }
    console.error(`emit: drift detected in ${plan.changed} derived file(s); run bun run emit:write -- <change-id>`);
    process.exit(1);
  }
  console.log(`emit: check pass (${plan.files.length} derived file(s) match)`);
} else {
  for (const row of plan.files.filter((item) => item.status !== "unchanged")) {
    await Bun.write(resolvePath(repoRoot, row.path), row.expected);
  }
  const updated = { ...files };
  for (const row of plan.files.filter((item) => item.status !== "unchanged")) updated[row.path] = row.expected;
  const verified = buildEmitPlan(updated, config, ALL_EMITTERS);
  if (verified.changed) {
    console.error(`emit: post-write verification failed for ${verified.changed} file(s)`);
    process.exit(1);
  }
  console.log(`emit: wrote ${plan.changed} file(s) for ${change}`);
}
