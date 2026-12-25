import { describe, expect, it } from "bun:test";
import { docsEmitter } from "./emit-docs.ts";
import type { FileMap } from "./types.ts";

const ISSUES = "docs/issues.md";
const TODO = "docs/todo.md";
const CHANGELOG = "docs/changelog.csv";
const CANONICAL_ISSUE = "| ISS-010 | open | medium | Derived artifact emitters need generated-file drift checks. | bun run emit:check | Enforced by the derived-artifacts-contract. |";
const CANONICAL_TODO = "- [x] Derive spine/docs artifacts from authoring sources with Oujiji emitters.";

function files(): FileMap {
  return {
    [ISSUES]: [
      "# Issues",
      "",
      "Narrative outside the region is preserved.",
      "",
      "<!-- oujiji:begin status -->",
      "| ISS-002 | open | low | A second row. | check | keep |",
      "<!-- oujiji:end status -->",
      "",
      "Footer outside the region is preserved.",
      "",
    ].join("\n"),
    [TODO]: [
      "# Todo",
      "",
      "<!-- oujiji:begin status -->",
      "- [ ] A manual task.",
      "<!-- oujiji:end status -->",
      "",
    ].join("\n"),
    [CHANGELOG]: "key,domain,message\nKUMO-INIT,governance,Initial row\n",
  };
}

function generate() {
  return docsEmitter.generate(files());
}

describe("test.oujiji.docs.emit", () => {
  it("adds canonical rows exactly once inside the status regions", () => {
    const output = generate();
    expect(output[ISSUES]).toContain(CANONICAL_ISSUE);
    expect(output[ISSUES].split(CANONICAL_ISSUE)).toHaveLength(2);
    expect(output[TODO]).toContain(CANONICAL_TODO);
    expect(output[TODO].split(CANONICAL_TODO)).toHaveLength(2);
  });

  it("preserves unmarked bytes, existing rows and the changelog header", () => {
    const output = generate();
    expect(output[ISSUES]).toContain("Narrative outside the region is preserved.");
    expect(output[ISSUES]).toContain("Footer outside the region is preserved.");
    expect(output[ISSUES]).toContain("| ISS-002 | open | low | A second row. | check | keep |");
    expect(output[TODO]).toContain("- [ ] A manual task.");
    expect(output[CHANGELOG].split("\n")[0]).toBe("key,domain,message");
    expect(output[CHANGELOG]).toContain("KUMO-INIT,governance,Initial row");
    expect(output[CHANGELOG]).toContain("OUJIJI-EMIT,derived-artifacts,Added Kumo spine/docs emitters with check/write CLI");
  });

  it("is idempotent: a second generation produces byte-identical docs", () => {
    const first = generate();
    const second = docsEmitter.generate(first);
    expect(second[ISSUES]).toBe(first[ISSUES]);
    expect(second[TODO]).toBe(first[TODO]);
    expect(second[CHANGELOG]).toBe(first[CHANGELOG]);
  });

  it("names the file when a status marker is missing", () => {
    const broken = files();
    broken[ISSUES] = "# Issues\n\nNo markers here.\n";
    expect(() => docsEmitter.generate(broken)).toThrow(ISSUES);
  });
});
