import { describe, expect, it } from "bun:test";
import { DEFAULT_CONFIG, validate } from "./validate.ts";
import type { FileMap } from "./types.ts";

function doc(title: string): string {
  return `# ${title}\n\nBody text.\n`;
}

function cleanFiles(): FileMap {
  const files: FileMap = {};
  for (const path of DEFAULT_CONFIG.docs) files[path] = doc(path);
  const ids = [...DEFAULT_CONFIG.surfaces, ...DEFAULT_CONFIG.commands];
  files["spine/spine.json"] = JSON.stringify({ surfaceIds: ids, toolIds: ids, commandIds: ids });
  files["spine/spine.yaml"] = ["# generated", "surfaceIds:", ...ids.map((id) => `  - ${id}`)].join("\n") + "\n";
  files[DEFAULT_CONFIG.registry] = JSON.stringify({
    surfaces: Object.fromEntries(DEFAULT_CONFIG.surfaces.map((id) => [id, {}])),
    commands: Object.fromEntries(DEFAULT_CONFIG.commands.map((id) => [id, {}])),
  });
  files["src/core/types.ts"] = `export const TOOL_IDS = [${DEFAULT_CONFIG.commands.map((id) => `"${id}"`).join(", ")}] as const;\n`;
  const cases: string[] = [];
  for (let i = 0; i < DEFAULT_CONFIG.minTests; i++) cases.push(`it("case ${i}", () => {});`);
  files["tests/synthetic.test.ts"] = `describe("synthetic", () => {\n${cases.join("\n")}\n});\n`;
  return files;
}

describe("test.oujiji.validate", () => {
  it("passes on a clean synthetic tree", () => {
    const report = validate(cleanFiles());
    expect(report.ok).toBe(true);
    expect(report.counts.fail).toBe(0);
    expect(report.generator).toBe("oujiji");
  });

  it("fails with the exact id when a required document is missing", () => {
    const files = cleanFiles();
    delete files["docs/PLAN.md"];
    const report = validate(files);
    expect(report.ok).toBe(false);
    expect(report.checks.some((item) => item.id === "doc.missing.docs/PLAN.md" && item.status === "fail")).toBe(true);
  });

  it("warns about an unresolved relative doc link but does not fail", () => {
    const files = cleanFiles();
    files["docs/PLAN.md"] = `${doc("Plan")}[missing](./does-not-exist.md)\n`;
    const report = validate(files);
    expect(report.ok).toBe(true);
    expect(report.checks.some((item) => item.id === "docs.links" && item.status === "warn")).toBe(true);
  });

  it("warns when a configured surface is absent from the spine", () => {
    const files = cleanFiles();
    files["spine/spine.json"] = JSON.stringify({ surfaceIds: [], toolIds: [], commandIds: [] });
    files["spine/spine.yaml"] = "# generated\nsurfaceIds: []\n";
    const report = validate(files);
    expect(report.checks.some((item) => item.id === "spine.surface.cli" && item.status === "warn")).toBe(true);
  });

  it("fails when the deterministic test count is below the configured minimum", () => {
    const files = cleanFiles();
    files["tests/synthetic.test.ts"] = 'it("only one", () => {});\n';
    const report = validate(files);
    expect(report.ok).toBe(false);
    expect(report.checks.some((item) => item.id === "tests.count" && item.status === "fail")).toBe(true);
  });

  it("reports an unparseable spine blob with its path", () => {
    const files = cleanFiles();
    files["spine/spine.json"] = "{ not json";
    const report = validate(files);
    expect(report.ok).toBe(false);
    expect(report.checks.some((item) => item.id === "blob.parse.spine/spine.json" && item.status === "fail")).toBe(true);
  });
});
