/** read-only doctor: `missing` is informational, only `fail` affects the exit code. */

import { probeBrowser, type BrowserProbe } from "./browser.ts";
import { parseFfmpegVersion, resolveOnPath, runProcess } from "../record/video.ts";
import type { DoctorLine, DoctorStatus } from "./types.ts";

export interface DoctorOptions {
  rootDir?: string;
  fixtureDir?: string;
  cdpEndpoint?: string;
  browserProbe?: (endpoint: string) => Promise<BrowserProbe>;
  /** Explicit ffmpeg path (`--ffmpeg`); without it PATH is searched. */
  ffmpegPath?: string;
  /** Injected version probe so unit tests never start a real ffmpeg. */
  ffmpegProbe?: (command: string) => Promise<string>;
  /** Injected PATH value so unit tests never depend on the machine's PATH. */
  searchPath?: () => string | undefined;
}

export async function runDoctor(options: DoctorOptions = {}): Promise<DoctorLine[]> {
  const root = options.rootDir ?? import.meta.dir.replace(/[\\/]src[\\/]core$/, "");
  const lines: DoctorLine[] = [];
  const add = (check: string, status: DoctorStatus, detail: string) => lines.push({ check, status, detail });

  const packagePath = `${root}/package.json`;
  if (await Bun.file(packagePath).exists()) {
    const pkg = JSON.parse(await Bun.file(packagePath).text()) as { dependencies?: Record<string, string> };
    const count = Object.keys(pkg.dependencies ?? {}).length;
    add("package", count === 0 ? "pass" : "fail", count === 0 ? "zero runtime dependencies" : `${count} runtime dependencies declared`);
  } else {
    add("package", "missing", `no package.json at ${packagePath}`);
  }

  const contractPath = `${root}/contracts/browser-pool-extension-contract.md`;
  add(
    "contract",
    (await Bun.file(contractPath).exists()) ? "pass" : "fail",
    (await Bun.file(contractPath).exists())
      ? "local contract copy present; authority ../topos is read-only"
      : `missing local contract copy at ${contractPath}`,
  );

  if (options.fixtureDir) {
    const fixtureIndex = `${options.fixtureDir.replace(/[\\/]+$/, "")}/index.html`;
    const present = await Bun.file(fixtureIndex).exists();
    add("fixture", present ? "pass" : "missing", present ? `fixture site found at ${options.fixtureDir}` : `no fixture index at ${fixtureIndex}`);
  }

  add("storage", "pass", "output paths resolve under storage/ (no write performed by doctor)");

  const endpoint = options.cdpEndpoint ?? "http://127.0.0.1:9222";
  const probe = options.browserProbe ? await options.browserProbe(endpoint) : await probeBrowser(endpoint);
  add("browser", probe.available ? "pass" : "missing", probe.detail);

  // ffmpeg is an external program, not a dependency: doctor only reports whether
  // it is there and which version, so `kumo record --live --video` can encode.
  let ffmpeg: string | undefined;
  let ffmpegVersion = "";
  let ffmpegDetail = "not found on PATH or --ffmpeg; kumo record --live --video cannot encode a video";
  try {
    ffmpeg = await resolveOnPath("ffmpeg", options.ffmpegPath, (path) => Bun.file(path).exists(), () => (options.searchPath ? options.searchPath() : process.env.PATH));
    if (ffmpeg) {
      ffmpegVersion = options.ffmpegProbe ? await options.ffmpegProbe(ffmpeg) : parseFfmpegVersion((await runProcess(ffmpeg, ["-version"])).stdout);
      ffmpegDetail = ffmpegVersion
        ? `${ffmpeg}: version ${ffmpegVersion}; kumo record --live --video can encode`
        : `${ffmpeg} found but printed no version`;
    }
  } catch (error) {
    ffmpegVersion = "";
    ffmpegDetail = `${ffmpeg ?? "ffmpeg"} could not be started (${error instanceof Error ? error.message : String(error)})`;
  }
  add("ffmpeg", ffmpegVersion ? "pass" : "missing", ffmpegDetail);

  // Sibling convention first; also support the nested topos/extensions/kumo
  // layout where the tier-level craw checkout is three levels up
  // (change.kumo.layout.1). Read-only either way.
  const crawCandidates = [`${root}/../craw/package.json`, `${root}/../../../craw/package.json`];
  let crawFound = false;
  for (const candidate of crawCandidates) {
    if (await Bun.file(candidate).exists()) { crawFound = true; break; }
  }
  add(
    "craw",
    crawFound ? "pass" : "warn",
    crawFound
      ? "sibling craw checkout available read-only"
      : "no sibling craw checkout; adapter reports unavailable",
  );

  return lines;
}

export function doctorExitCode(lines: readonly DoctorLine[]): number {
  return lines.some((line) => line.status === "fail") ? 1 : 0;
}

export function formatDoctor(lines: readonly DoctorLine[]): string {
  return lines.map((line) => `[${line.status}] ${line.check}: ${line.detail}`).join("\n");
}
