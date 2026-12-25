// Validation-only CLI: bun run validate
import { readRepo, resolvePath } from "./files.ts";
import { mergeConfig, validate } from "./validate.ts";

const ENGINE = resolvePath(import.meta.dir, "..");
const ROOT = resolvePath(ENGINE, "..");
const OUT = resolvePath(ENGINE, "out");
const argv = process.argv.slice(2);
const rootFlag = argv.indexOf("--root");
const root = rootFlag >= 0 ? resolvePath(argv[rootFlag + 1] ?? ROOT) : ROOT;

const config = mergeConfig(JSON.parse(await Bun.file(resolvePath(ENGINE, "config.json")).text()));
const report = validate(await readRepo(root), config);
await Bun.write(resolvePath(OUT, "validation.json"), JSON.stringify(report, null, 2) + "\n");
for (const item of report.checks) {
  if (item.status !== "pass") console.log(`${item.status.toUpperCase()} ${item.id}: ${item.message}`);
}
console.log(`validate: ${report.counts.pass} pass / ${report.counts.warn} warn / ${report.counts.fail} fail`);
if (!report.ok) process.exitCode = 1;
