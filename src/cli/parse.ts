/** CLI argument parser. Command ids are identical to AGENT_TOOL_IDS. */

import { TOOL_IDS, type ToolId } from "../core/types.ts";
import { refuseVideoWithoutLive, VIDEO_DEFAULTS, resolveVideoSettings, type VideoSettings } from "../record/video.ts";

export interface CommonFlags {
  fixture?: string;
  out?: string;
  headless: boolean;
}

export type CliCommand =
  | ({ command: "doctor"; cdp?: string; ffmpeg?: string } & Partial<CommonFlags>)
  | ({ command: "scrape"; url: string; schema?: string } & Partial<CommonFlags>)
  | ({ command: "crawl"; url: string; depth: number; delay: number } & Partial<CommonFlags>)
  | ({ command: "interact"; url: string; profile: "ghost" | "humanize" | "plain"; seed?: string } & Partial<CommonFlags>)
  | ({ command: "record"; url?: string; mode: "frames" | "screencast"; live: boolean; all: boolean; cdp?: string; video?: boolean; videoSettings?: VideoSettings; ffmpeg?: string } & Partial<CommonFlags>)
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
      return { command, fixture, out, headless, cdp: takeValue(flags, "cdp"), ffmpeg: takeValue(flags, "ffmpeg") };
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
      // `*` (or --all) means "capture every page target the browser has open"
      // instead of naming one URL. Live capture is opt-in; the deterministic
      // path still needs a URL to label its scripted trace.
      const all = positional[0] === "*" || flags.has("all");
      const url = all ? undefined : requireUrl();
      const video = flags.has("video");
      // `--video` means "encode a real MP4 from live CDP frames". It needs the
      // live capture path, so it is refused where only the deterministic
      // renderer or the in-place burst capture would run.
      refuseVideoWithoutLive(video, flags.has("live"));
      if (video && all) throw new Error("--all cannot be combined with --video: record one URL per video");
      const videoSettings = video
        ? resolveVideoSettings({ fps: numberFlag("fps", VIDEO_DEFAULTS.fps), durationMs: numberFlag("duration", VIDEO_DEFAULTS.durationMs) })
        : undefined;
      return { command, url, out, headless, mode, live: flags.has("live"), all, cdp: takeValue(flags, "cdp"), video, videoSettings, ffmpeg: takeValue(flags, "ffmpeg") };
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
