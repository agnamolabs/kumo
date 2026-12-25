import { describe, expect, it } from "bun:test";
import { validate } from "../scripts/validate.ts";

describe("test.validate.gates", () => {
  it("reproduces the success block with no failures", async () => {
    const result = await validate();
    expect(result.failures).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.passed.some((line) => line.includes("contract.authority"))).toBe(true);
    expect(result.passed.some((line) => line.includes("mcp.call"))).toBe(true);
  });
});

describe("test.validate.mutation-trap", () => {
  it("names the broken capability when an expected hash is wrong", async () => {
    const result = await validate({ mutation: "scrape" });
    expect(result.ok).toBe(false);
    expect(result.failures.some((line) => line.includes("mutation.scrape") && line.includes("scrape"))).toBe(true);
  });

  it("traps record and interact capabilities independently", async () => {
    const record = await validate({ mutation: "record-frames" });
    const interact = await validate({ mutation: "interact-ghost" });
    expect(record.failures.some((line) => line.includes("mutation.record-frames"))).toBe(true);
    expect(interact.failures.some((line) => line.includes("mutation.interact-ghost"))).toBe(true);
  });
});
