// Deterministic repository reader. Paths are POSIX-style and always sorted.
// Uses only Bun's built-ins so Kumo keeps zero dependencies (dev or runtime).
import type { FileMap } from "./types.ts";

const SKIP_DIRS = new Set([".git", "node_modules", "dist", "target", "releases", ".vscode", "out", "storage"]);
const TEXT_EXT = new Set([".ts", ".tsx", ".js", ".json", ".yaml", ".yml", ".md", ".csv", ".html"]);
const EXCLUDED_FILES = new Set(["oujiji-engine/baseline.json"]);

export function toPosix(path: string): string {
  return path.split("\\").join("/");
}

export function isTextFile(path: string): boolean {
  const dot = path.lastIndexOf(".");
  return dot >= 0 && TEXT_EXT.has(path.slice(dot).toLowerCase());
}

/** Read every text file below root, excluding generated/vendor directories. */
export async function readRepo(root: string): Promise<FileMap> {
  const out: FileMap = {};
  for await (const entry of new Bun.Glob("**/*").scan({ cwd: root })) {
    const rel = toPosix(entry);
    const segments = rel.split("/");
    if (segments.some((segment) => SKIP_DIRS.has(segment))) continue;
    if (EXCLUDED_FILES.has(rel) || !isTextFile(rel)) continue;
    out[rel] = (await Bun.file(`${root}/${rel}`).text()).replace(/^\uFEFF/, "");
  }
  return out;
}

export function sortedKeys<T>(map: Record<string, T>): string[] {
  return Object.keys(map).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Join and normalize path segments without a node:path dependency. */
export function resolvePath(...parts: string[]): string {
  const segments: string[] = [];
  for (const part of parts) {
    for (const segment of part.split(/[\\/]/)) {
      if (!segment || segment === ".") continue;
      if (segment === "..") segments.pop();
      else segments.push(segment);
    }
  }
  return segments.join("/");
}
