import { describe, expect, it } from "bun:test";
import {
  buildInventory, buildTestMatrix, collectCommands, collectDocs, collectFeatures,
  collectFunctions, collectTests,
} from "./scan.ts";
import type { FileMap, Inventory } from "./types.ts";

const REGISTRY = {
  surfaces: { "z.surface": { label: "Z" }, "a.surface": { label: "A" } },
  nodes: { "n.node": { label: "N" } },
  tools: { "t.tool": { label: "T" } },
  commands: { scrape: { label: "Scrape" }, doctor: { label: "Doctor" } },
};

function files(): FileMap {
  return {
    "docs/registry.kumo.json": JSON.stringify(REGISTRY),
    "src/example.ts": [
      "export function alpha(x: number): number { return x; }",
      "export const beta = (x: number): number => x + 1;",
      "function internal() { return 0; }",
      "switch (name) {",
      '  case "doctor": break;',
      '  case "scrape": break;',
      "}",
    ].join("\n"),
    "tests/example.test.ts": [
      'describe("synthetic", () => {',
      '  it("doctor works", () => {});',
      '  it("alpha works", () => {});',
      "});",
    ].join("\n"),
    "docs/PLAN.md": "# Plan\n\nText.\n",
  };
}

describe("test.oujiji.scan", () => {
  it("collects functions and arrows in path order with an exported flag", () => {
    const functions = collectFunctions(files());
    expect(functions.map((item) => item.name)).toEqual(["alpha", "beta", "internal"]);
    expect(functions.map((item) => item.exported)).toEqual([true, true, false]);
    expect(functions.map((item) => item.id)).toEqual(functions.map((item) => item.id).sort());
  });

  it("collects command ids from dispatch and the registry without duplicates", () => {
    const commands = collectCommands(files());
    const ids = [...new Set(commands.map((item) => item.id))].sort();
    expect(ids).toEqual(["doctor", "scrape"]);
  });

  it("collects registry features sorted by group and id", () => {
    const features = collectFeatures(files());
    expect(features.map((item) => item.group + ":" + item.id)).toEqual([
      "node:n.node",
      "surface:a.surface",
      "surface:z.surface",
      "tool:t.tool",
    ]);
  });

  it("collects docs and bun:test suites with stable ids", () => {
    expect(collectDocs(files()).map((item) => item.path)).toEqual(["docs/PLAN.md", "docs/registry.kumo.json"].filter((path) => path.endsWith(".md")));
    const tests = collectTests(files());
    expect(tests.map((item) => item.id)).toEqual([
      "synthetic > alpha works",
      "synthetic > doctor works",
    ]);
  });

  it("builds a sorted Kumo inventory with counts and no fabricated records", () => {
    const inventory = buildInventory(files(), ["docs/PLAN.md"]);
    expect(inventory.project).toBe("kumo");
    expect(inventory.generator).toBe("oujiji");
    expect(inventory.counts.docs).toBe(1);
    expect(inventory.counts.tests).toBe(2);
    expect(inventory.features.length).toBe(4);
    expect(inventory.gaps).toHaveLength(0);
    expect(inventory.docs.map((item) => item.path)).toEqual(inventory.docs.map((item) => item.path).sort());
  });

  it("classifies matrix rows as covered, untested or planned", () => {
    const inventory: Inventory = buildInventory(files(), ["docs/PLAN.md"]);
    const text = files()["tests/example.test.ts"];
    const matrix = buildTestMatrix(inventory, text, files());
    const doctorRow = matrix.find((row) => row.id === "doctor" && row.kind === "command");
    expect(doctorRow?.covered).toBe(true);
    expect(doctorRow?.status).toBe("covered");
    const surfaceRow = matrix.find((row) => row.id === "z.surface");
    expect(surfaceRow?.status).toBe("planned");
    expect(matrix.map((row) => `${row.kind}:${row.id}`)).toEqual(matrix.map((row) => `${row.kind}:${row.id}`).sort());
  });
});
