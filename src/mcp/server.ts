/** Minimal MCP-compatible JSON-RPC surface over an injected line transport. */

import type { ToolRegistry } from "../agent/tools.ts";
import type { JsonObject, JsonValue } from "../core/types.ts";

export interface McpSink {
  write(line: string): void;
}

export interface McpServer {
  handleObject(message: JsonObject): Promise<JsonObject | null>;
  handle(text: string): Promise<void>;
  start(lines: AsyncIterable<string>): Promise<void>;
}

function object(value: unknown): JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : {};
}

export function createMcpServer(registry: ToolRegistry, sink: McpSink): McpServer {
  async function handleObject(message: JsonObject): Promise<JsonObject | null> {
    const id = message.id ?? null;
    const method = String(message.method ?? "");
    const params = object(message.params);

    if (method === "tools/list") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          tools: registry.list().map((tool) => ({
            name: tool.id,
            title: tool.title,
            description: tool.description,
            inputSchema: tool.inputSchema,
            successAssertion: tool.successAssertion,
          })),
        },
      };
    }
    if (method === "tools/call") {
      const name = String(params.name ?? params.tool ?? "");
      const result = await registry.call(name, object(params.arguments ?? params.input));
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(result.output) }],
          isError: !result.ok,
        },
      };
    }
    if (method === "resources/list") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          resources: registry.list().map((tool) => ({
            uri: `kumo://tool/${tool.id}`,
            name: tool.id,
            description: tool.successAssertion,
            mimeType: "application/json",
          })),
        },
      };
    }
    if (method === "resources/read") {
      const uri = String(params.uri ?? "");
      const toolId = uri.startsWith("kumo://tool/") ? uri.slice("kumo://tool/".length) : "";
      const tool = registry.get(toolId);
      if (!tool) {
        return { jsonrpc: "2.0", id, error: { code: -32002, message: `unknown resource: ${uri}` } };
      }
      return {
        jsonrpc: "2.0",
        id,
        result: { contents: [{ uri, mimeType: "application/json", text: JSON.stringify(tool) }] },
      };
    }
    if (id === null) return null;
    return { jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${method}` } };
  }

  async function handle(text: string): Promise<void> {
    if (!text.trim()) return;
    const message = JSON.parse(text) as JsonObject;
    const response = await handleObject(message);
    if (response) sink.write(`${JSON.stringify(response)}\n`);
  }

  return {
    handleObject,
    handle,
    async start(lines) {
      for await (const line of lines) await handle(line);
    },
  };
}

/** Splits a byte stream into lines without buffering the whole input. */
export function lineStream(chunks: AsyncIterable<Uint8Array>): AsyncIterable<string> {
  return {
    async *[Symbol.asyncIterator]() {
      const decoder = new TextDecoder();
      let buffer = "";
      for await (const chunk of chunks) {
        buffer += decoder.decode(chunk, { stream: true });
        let index = buffer.indexOf("\n");
        while (index >= 0) {
          yield buffer.slice(0, index);
          buffer = buffer.slice(index + 1);
          index = buffer.indexOf("\n");
        }
      }
      if (buffer.trim()) yield buffer;
    },
  };
}

export type McpResponse = JsonValue;
