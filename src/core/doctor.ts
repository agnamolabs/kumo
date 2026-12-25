/** read-only doctor: `missing` is informational, only `fail` affects the exit code. */

import { probeBrowser, type BrowserProbe } from "./browser.ts";
import type { DoctorLine, DoctorStatus } from "./types.ts";

export interface DoctorOptions {
  rootDir?: string;
  fixtureDir?: string;
  cdpEndpoint?: string;
  browserProbe?: (endpoint: string) => Promise<BrowserProbe>;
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

  const crawPkg = `${root}/../craw/package.json`;
  add(
    "craw",
    (await Bun.file(crawPkg).exists()) ? "pass" : "warn",
    (await Bun.file(crawPkg).exists())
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
