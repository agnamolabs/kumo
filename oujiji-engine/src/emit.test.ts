import { describe, expect, it } from "bun:test";
import { GENERATED_MARKER, buildEmitPlan, hasGeneratedMarker, renderEmitPlan, replaceMarkedRegion } from "./emit.ts";
import type { Emitter } from "./emit-contract.ts";
import type { FileMap } from "./types.ts";
import { DEFAULT_CONFIG } from "./validate.ts";

function emitter(id: string, generated: Record<string, string>, outputs?: string[]): Emitter {
  return {
    id,
    title: id,
    inputs: [],
    outputs: outputs ?? Object.keys(generated),
    invariants: [],
    generate: () => generated,
  };
}

describe("test.oujiji.emit.plan", () => {
  it("classifies create, unchanged and update rows and sorts by path", () => {
    const files: FileMap = {
      "spine/a.json": "old\n",
      "spine/b.json": "same\n",
    };
    const plan = buildEmitPlan(files, DEFAULT_CONFIG, [
      emitter("spine", { "spine/b.json": "same\n", "spine/a.json": "new\n", "spine/c.json": "created\n" }),
    ]);
    expect(plan.changed).toBe(2);
    expect(plan.files.map((row) => row.path)).toEqual(["spine/a.json", "spine/b.json", "spine/c.json"]);
    expect(plan.files.map((row) => row.status)).toEqual(["update", "unchanged", "create"]);
    expect(plan.files[0].actual).toBe("old\n");
  });

  it("rejects undeclared outputs and duplicate path claims", () => {
    const undeclared = { "spine/x.json": "x\n" };
    expect(() => buildEmitPlan({}, DEFAULT_CONFIG, [emitter("spine", undeclared, [])])).toThrow("undeclared output path");
    expect(() => buildEmitPlan({}, DEFAULT_CONFIG, [
      emitter("docs", { "spine/x.json": "a\n" }),
      emitter("spine", { "spine/x.json": "b\n" }),
    ])).toThrow("claimed by emitters");
  });

  it("renders a deterministic plan with no environment or clock data", () => {
    const files: FileMap = { "spine/a.json": "old\n" };
    const emitters = [emitter("spine", { "spine/a.json": "new\n" })];
    const first = renderEmitPlan(buildEmitPlan(files, DEFAULT_CONFIG, emitters));
    const second = renderEmitPlan(buildEmitPlan(files, DEFAULT_CONFIG, emitters));
    expect(first).toBe(second);
    expect(first.startsWith("# Oujiji emit plan")).toBe(true);
    expect(first).toContain("[update] spine spine/a.json");
    expect(first).toContain("Changed: 1");
  });

  it("preserves markers when replacing a fenced region", () => {
    const original = "<!-- oujiji:begin status -->\nold\n<!-- oujiji:end status -->\n";
    const result = replaceMarkedRegion(original, "status", "new\n");
    expect(result).toBe("<!-- oujiji:begin status -->\nnew\n<!-- oujiji:end status -->\n");
    expect(() => replaceMarkedRegion(original, "other", "x")).toThrow("Missing marker");
  });

  it("requires generated blobs to carry the marker", () => {
    const generated = `{\n  "notice": "${GENERATED_MARKER}"\n}\n`;
    expect(hasGeneratedMarker(generated)).toBe(true);
    expect(hasGeneratedMarker('{"notice":"hand written"}')).toBe(false);
  });
});
