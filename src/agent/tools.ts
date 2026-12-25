/** Stable tool ids shared verbatim by CLI commands, agent descriptors and MCP. */

import { TOOL_IDS, type JsonObject, type JsonValue, type ToolCallResult, type ToolDescriptor, type ToolId } from "../core/types.ts";

export const AGENT_TOOL_IDS = TOOL_IDS;

export const TOOL_DESCRIPTORS: Record<ToolId, ToolDescriptor> = {
  doctor: {
    id: "doctor",
    title: "Doctor",
    description: "Check fixture, package, contract, storage and browser prerequisites without secrets.",
    inputSchema: { type: "object", properties: { fixture: { type: "string" } }, additionalProperties: false },
    successAssertion: "Reports zero fail statuses and reports browser as missing when no CDP endpoint is available.",
  },
  scrape: {
    id: "scrape",
    title: "Scrape",
    description: "Extract ordered, provenance-tagged records from one URL.",
    inputSchema: {
      type: "object",
      required: ["url"],
      properties: { url: { type: "string" }, fixture: { type: "string" }, schema: { type: "string" } },
      additionalProperties: false,
    },
    successAssertion: "Returns at least one JSON-LD/schema record and two fixture runs are byte-identical.",
  },
  crawl: {
    id: "crawl",
    title: "Crawl",
    description: "Crawl a local fixture site with robots, depth, delay and retry handling.",
    inputSchema: {
      type: "object",
      required: ["url"],
      properties: {
        url: { type: "string" }, fixture: { type: "string" }, depth: { type: "number" }, delay: { type: "number" },
      },
      additionalProperties: false,
    },
    successAssertion: "Writes Craw-compatible stream.jsonl and CONTEXT.json; repeated runs are byte-identical.",
  },
  interact: {
    id: "interact",
    title: "Interact",
    description: "Produce a bounded human-like input trace with --ghost or --humanize shaping.",
    inputSchema: {
      type: "object",
      required: ["url"],
      properties: {
        url: { type: "string" }, profile: { type: "string", enum: ["ghost", "humanize", "plain"] }, seed: { type: "string" },
      },
      additionalProperties: false,
    },
    successAssertion: "Trace event count is bounded and timestamps advance on the virtual clock.",
  },
  record: {
    id: "record",
    title: "Record",
    description: "Record a deterministic frame manifest, a native screencast descriptor, or with live+video a real MP4 capture of one run.",
    inputSchema: {
      type: "object",
      required: ["url"],
      properties: {
        url: { type: "string" }, mode: { type: "string", enum: ["frames", "screencast"] }, live: { type: "boolean" }, video: { type: "boolean" },
        fps: { type: "number" }, durationMs: { type: "number" }, cdp: { type: "string" }, ffmpeg: { type: "string" }, all: { type: "boolean" },
      },
      additionalProperties: false,
    },
    successAssertion: "Frames replay without a browser; screencast and video artifacts explicitly report deterministic:false, and a video is verified by ffprobe.",
  },
  replay: {
    id: "replay",
    title: "Replay",
    description: "Replay a frame manifest or describe a screencast artifact without live I/O.",
    inputSchema: {
      type: "object",
      required: ["manifest"],
      properties: { manifest: { type: "string" } },
      additionalProperties: false,
    },
    successAssertion: "Replay output is a pure function of the manifest and matches its frame hashes.",
  },
  mcp: {
    id: "mcp",
    title: "MCP",
    description: "Expose the same tool ids over an MCP-compatible JSON-RPC transport.",
    inputSchema: {
      type: "object",
      properties: { stdio: { type: "boolean" } },
      additionalProperties: false,
    },
    successAssertion: "tools/list returns exactly the agent tool ids and tools/call dispatches one successfully.",
  },
};

export type ToolExecutor = (input: JsonObject) => Promise<JsonValue>;

export interface ToolRegistry {
  list(): ToolDescriptor[];
  get(id: string): ToolDescriptor | undefined;
  call(id: string, input: JsonObject): Promise<ToolCallResult>;
}

export function createToolRegistry(executors: Record<ToolId, ToolExecutor>): ToolRegistry {
  return {
    list: () => TOOL_IDS.map((id) => TOOL_DESCRIPTORS[id]),
    get: (id) => TOOL_DESCRIPTORS[id as ToolId],
    async call(id, input) {
      const descriptor = TOOL_DESCRIPTORS[id as ToolId];
      if (!descriptor) return { tool: id as ToolId, ok: false, output: { error: `unknown tool: ${id}` } };
      try {
        return { tool: descriptor.id, ok: true, output: await executors[descriptor.id](input) };
      } catch (error) {
        return {
          tool: descriptor.id,
          ok: false,
          output: { error: error instanceof Error ? error.message : String(error) },
        };
      }
    },
  };
}
