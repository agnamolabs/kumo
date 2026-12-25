/**
 * Local, deterministic JSON-Schema-shaped field validation. No model call and
 * no dependency: supports `type: "object"`, `required[]`, and property `type`
 * checks for string, number, boolean, object and array.
 *
 * Idea reimplemented from the schema-guided extraction documented for
 * Firecrawl (AGPL-3.0 -- behavior only) and Scrapezy (hosted service -- docs
 * only); messages are Kumo-owned and sorted for byte-stable output.
 */

import type { JsonObject, JsonValue } from "../core/types.ts";

function isRecord(value: JsonValue | undefined): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function typeMatches(value: JsonValue, expected: string): boolean {
  switch (expected) {
    case "string": return typeof value === "string";
    case "number": return typeof value === "number";
    case "integer": return typeof value === "number" && Number.isInteger(value);
    case "boolean": return typeof value === "boolean";
    case "object": return isRecord(value);
    case "array": return Array.isArray(value);
    case "null": return value === null;
    default: return true;
  }
}

/** Return sorted validation messages; an empty array means the fields satisfy the schema. */
export function validateSchema(fields: JsonObject, schema?: JsonObject): string[] {
  if (!schema) return [];
  const messages: string[] = [];

  if (schema.type !== undefined && schema.type !== "object") {
    messages.push(`unsupported root type: ${String(schema.type)}`);
  }

  const required = schema.required;
  if (Array.isArray(required)) {
    for (const name of required) {
      if (typeof name === "string" && !(name in fields)) {
        messages.push(`missing required field: ${name}`);
      }
    }
  }

  const properties = schema.properties;
  if (isRecord(properties)) {
    for (const [name, spec] of Object.entries(properties)) {
      if (!(name in fields) || !isRecord(spec)) continue;
      const expected = spec.type;
      if (typeof expected === "string" && !typeMatches(fields[name] as JsonValue, expected)) {
        messages.push(`field ${name} expected ${expected}`);
      }
    }
  }

  return messages.sort();
}
