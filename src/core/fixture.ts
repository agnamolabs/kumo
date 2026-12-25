/**
 * Deterministic local fixture transport. No live network is used by default tests:
 * URLs are mapped to files under a fixture directory with a fixed origin.
 */

import type { FetchLike, HeaderBag, HttpResponseLike } from "./types.ts";

export const FIXTURE_ORIGIN = "http://localhost:41737/";

export function fixtureUrl(rootDir: string, pathname: string, origin = FIXTURE_ORIGIN): string {
  const path = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return new URL(path, origin).href;
}

function headers(values: Record<string, string>): HeaderBag {
  const lower = new Map(Object.entries(values).map(([key, value]) => [key.toLowerCase(), value]));
  return { get: (name) => lower.get(name.toLowerCase()) ?? null };
}

function response(url: string, status: number, body: string, contentType: string): HttpResponseLike {
  return {
    status,
    ok: status >= 200 && status < 300,
    url,
    headers: headers({ "content-type": contentType }),
    text: async () => body,
  };
}

/** Maps http://localhost|127.0.0.1 fixture URLs to files on disk. Never follows external URLs. */
export function createFixtureFetch(rootDir: string, origin = FIXTURE_ORIGIN): FetchLike {
  const base = new URL(origin);
  return async (url) => {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return response(url, 400, "invalid url", "text/plain; charset=utf-8");
    }
    if (parsed.protocol !== "http:" || parsed.hostname !== base.hostname || parsed.port !== base.port) {
      return response(url, 400, "fixture fetch accepts only the configured local origin", "text/plain; charset=utf-8");
    }
    const decoded = decodeURIComponent(parsed.pathname);
    if (decoded.includes("..") || decoded.includes("\0")) {
      return response(url, 400, "unsafe fixture path", "text/plain; charset=utf-8");
    }
    const relative = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
    const file = Bun.file(`${rootDir.replace(/[\\/]+$/, "")}/${relative}`);
    if (!(await file.exists())) {
      return response(parsed.href, 404, "", "text/plain; charset=utf-8");
    }
    const body = await file.text();
    const contentType = relative.endsWith(".xml")
      ? "application/xml; charset=utf-8"
      : relative.endsWith(".json")
        ? "application/json; charset=utf-8"
        : "text/html; charset=utf-8";
    return response(parsed.href, 200, body, contentType);
  };
}

/** Opt-in local HTTP server; default tests use createFixtureFetch instead. */
export function startFixtureServer(rootDir: string, port: number, hostname = "127.0.0.1") {
  const fetchFixture = createFixtureFetch(rootDir, `http://${hostname}:${port}/`);
  const server = Bun.serve({
    port,
    hostname,
    fetch: async (request) => {
      const result = await fetchFixture(request.url);
      return new Response(await result.text(), {
        status: result.status,
        headers: { "content-type": result.headers.get("content-type") ?? "text/plain; charset=utf-8" },
      });
    },
  });
  return { url: `http://${hostname}:${server.port}/`, stop: () => server.stop(true) };
}
