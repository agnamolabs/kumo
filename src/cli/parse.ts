/** CLI argument parser. Command ids are identical to AGENT_TOOL_IDS. */

import { TOOL_IDS, type ToolId } from "../core/types.ts";

export interface CommonFlags {
  fixture?: string;
  out?: string;
  headless: boolean;
}

export type CliCommand =
  | ({ command: "doctor"; cdp?: string } & Partial<CommonFlags>)
  | ({ command: "scrape"; url: string; schema?: string } & Partial<CommonFlags>)
  | ({ command: "crawl"; url: string; depth: number; delay: number } & Partial<CommonFlags>)
  | ({ command: "interact"; url: string; profile: "ghost" | "humanize" | "plain"; seed?: string } & Partial<CommonFlags>)
  | ({ command: "record"; url: string; mode: "frames" | "screencast" } & Partial<CommonFlags>)
  | { command: "replay"; manifest: string }
  | { command: "mcp"; stdio: boolean };

function takeValue(flags: Map<string, string>, name: string): string | undefined {
  return flags.get(name);
}

export function parseCliArgs(argv: readonly string[]): CliCommand {
  const [command, ...rest] = argv;
  if (!command || !TOOL_IDS.includes(command as ToolId)) {
    throw new Error(`unknown command: ${command ?? "(none)"}. Expected one of ${TOOL_IDS.join(", ")}`);
  }

  const positional: string[] = [];
  const flags = new Map<string, string>();
  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i]!;
    if (!token.startsWith("--")) {
      positional.push(token);
      continue;
    }
    const [rawName, inlineValue] = token.slice(2).split("=", 2);
    const name = rawName!;
    if (inlineValue !== undefined) {
      flags.set(name, inlineValue);
      continue;
    }
    const next = rest[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      flags.set(name, next);
      i += 1;
    } else {
      flags.set(name, "true");
    }
  }

  const fixture = takeValue(flags, "fixture");
  const out = takeValue(flags, "out");
  const headless = flags.has("headed") ? false : true;
  const requireUrl = () => {
    const url = positional[0];
    if (!url) throw new Error(`${command} requires a URL`);
    return url;
  };
  const numberFlag = (name: string, fallback: number) => {
    const raw = flags.get(name);
    if (raw === undefined) return fallback;
    const value = Number(raw);
    if (!Number.isFinite(value)) throw new Error(`--${name} must be a number`);
    return value;
  };

  switch (command) {
    case "doctor":
      return { command, fixture, out, headless, cdp: takeValue(flags, "cdp") };
    case "scrape":
      return { command, url: requireUrl(), fixture, out, headless, schema: takeValue(flags, "schema") };
    case "crawl":
      return {
        command,
        url: requireUrl(),
        fixture,
        out,
        headless,
        depth: numberFlag("depth", 2),
        delay: numberFlag("delay", 0),
      };
    case "interact": {
      const ghost = flags.has("ghost");
      const humanize = flags.has("humanize");
      if (ghost && humanize) throw new Error("--ghost and --humanize are mutually exclusive");
      const profile = ghost ? "ghost" : humanize ? "humanize" : "plain";
      return { command, url: requireUrl(), fixture, out, headless, profile, seed: takeValue(flags, "seed") };
    }
    case "record": {
      const mode = flags.get("record") ?? "frames";
      if (mode !== "frames" && mode !== "screencast") {
        throw new Error(`--record must be frames or screencast, received ${mode}`);
      }
      return { command, url: requireUrl(), fixture, out, headless, mode };
    }
    case "replay": {
      const manifest = positional[0] ?? takeValue(flags, "manifest");
      if (!manifest) throw new Error("replay requires a manifest path");
      return { command, manifest };
    }
    case "mcp":
      return { command, stdio: true };
    default:
      throw new Error(`unsupported command: ${command}`);
  }
}
