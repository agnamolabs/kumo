import { describe, expect, it } from "bun:test";
import { tmpdir } from "node:os";
import { AGENT_TOOL_IDS, TOOL_DESCRIPTORS, createToolRegistry } from "../src/agent/tools.ts";
import { createExecutors, dispatch, executeCli, FIXTURE_NOW } from "../src/cli/index.ts";
import { parseCliArgs } from "../src/cli/parse.ts";
import { fixtureUrl } from "../src/core/fixture.ts";
import { TOOL_IDS } from "../src/core/types.ts";
import { createMcpServer } from "../src/mcp/server.ts";

const fixture = "tests/fixtures/site";
const url = fixtureUrl(fixture, "index.html");

describe("test.surfaces.shared-ids", () => {
  it("uses the same ids for CLI, agent descriptors and MCP", () => {
    expect([...TOOL_IDS]).toEqual([...AGENT_TOOL_IDS]);
    expect(Object.keys(TOOL_DESCRIPTORS).sort()).toEqual([...TOOL_IDS].sort());
    expect(parseCliArgs(["doctor"]).command).toBe("doctor");
    expect(parseCliArgs(["mcp"]).command).toBe("mcp");
  });

  it("rejects ambiguous or invalid flags", () => {
    expect(() => parseCliArgs(["interact", url, "--ghost", "--humanize"])).toThrow("mutually exclusive");
    expect(() => parseCliArgs(["record", url, "--record", "video"])).toThrow("frames or screencast");
    expect(() => parseCliArgs(["scrape"])).toThrow("requires a URL");
  });

  it("honors --headed as the opt-out of default headless mode", () => {
    const headlessOf = (args: string[]) => {
      const command = parseCliArgs(args);
      return "headless" in command ? command.headless : undefined;
    };
    expect(headlessOf(["crawl", url])).toBe(true);
    expect(headlessOf(["crawl", url, "--headed"])).toBe(false);
  });
});

describe("test.surfaces.mcp", () => {
  it("calls a tool deterministically through an in-memory transport", async () => {
    const lines: string[] = [];
    const server = createMcpServer(createToolRegistry(createExecutors()), { write: (line) => lines.push(line) });
    const listed = await server.handleObject({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const tools = (listed?.result as { tools: Array<{ name: string }> }).tools;
    expect(tools.map((tool) => tool.name)).toEqual([...TOOL_IDS]);

    const response = await server.handleObject({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "scrape", arguments: { url, fixture } },
    });
    const result = response?.result as { isError: boolean; content: Array<{ text: string }> };
    expect(result.isError).toBe(false);
    expect(result.content[0]?.text).toContain("Kumo Test Widget");

    await server.handle(`${JSON.stringify({ jsonrpc: "2.0", id: 3, method: "resources/list" })}\n`);
    expect(lines.join("")).toContain("kumo://tool/doctor");
  });

  it("reports unknown tools without throwing", async () => {
    const registry = createToolRegistry(createExecutors());
    const result = await registry.call("nope", {});
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result.output)).toContain("unknown tool");
  });
});

describe("test.surfaces.cli", () => {
  it("runs doctor and scrape through the CLI dispatcher", async () => {
    // Injected: no default test may start a real ffmpeg.
    const doctor = await dispatch({ command: "doctor", fixture, headless: true }, { searchPath: () => "", ffmpegProbe: async () => { throw new Error("a default test tried to start a real ffmpeg"); } });
    expect(doctor.exitCode).toBe(0);
    const scrape = await dispatch({ command: "scrape", url, fixture, headless: true, out: `${tmpdir()}/opencode/kumo-cli-scrape` });
    expect(JSON.stringify(scrape.output)).toContain("Kumo Test Widget");
    expect((scrape.output as { records: Array<{ retrievedAt: string }> }).records[0]?.retrievedAt).toBe(FIXTURE_NOW);
  });

  it("returns a usage error for an unknown command", async () => {
    let error = "";
    const code = await executeCli(["nope"], { out: () => {}, err: (text) => { error += text; } });
    expect(code).toBe(2);
    expect(error).toContain("unknown command");
  });
});
