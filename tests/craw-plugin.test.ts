import { describe, expect, it } from "bun:test";
import { createFixtureFetch, FIXTURE_ORIGIN } from "../src/core/fixture.ts";
import plugin, { KUMO_MANIFEST, manifest, scrape, run } from "../src/craw-plugin/plugin.ts";

const fixtureFetch = createFixtureFetch("tests/fixtures/site");
const url = `${FIXTURE_ORIGIN}index.html`;

describe("test.craw-plugin.manifest", () => {
  it("contains every verified required field and a valid id", () => {
    const value = manifest();
    for (const field of ["id", "name", "title", "description", "version", "npmName", "kind", "endpoints", "vertical", "license"] as const) {
      expect(Boolean(value[field])).toBe(true);
    }
    expect(value.id).toBe("kumo");
    expect(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value.id)).toBe(true);
    expect(value.kind).toBe("plugin");
    expect(value.npmName).toBe("@agnamo/kumo");
    expect(KUMO_MANIFEST.endpoints).toEqual(["scrape", "run", "doctor"]);
    expect(value.endpoints).not.toBe(KUMO_MANIFEST.endpoints);
  });

  it("exports hooks on the default plugin object, not just manifest()", () => {
    expect(typeof plugin.manifest).toBe("function");
    expect(typeof plugin.scrape).toBe("function");
    expect(typeof plugin.run).toBe("function");
    expect(typeof plugin.doctor).toBe("function");
  });
});

describe("test.craw-plugin.records", () => {
  it("returns exactly { records, errors } with Craw-shaped records", async () => {
    const result = await scrape([url], { fetch: fixtureFetch, now: "2020-01-01T00:00:00.000Z" });
    expect(Object.keys(result).sort()).toEqual(["errors", "records"]);
    expect(result.errors).toEqual([]);
    const record = result.records[0]!;
    expect(record.schemaVersion).toBe(1);
    expect(/^[0-9a-f]{16}$/.test(record.id)).toBe(true);
    expect(record.url).toBe(url);
    expect(record.terms).toBe("public-page");
    expect(record.extractedBy).toBe("jsonld");
    expect(record.title).toBe("Kumo Fixture Home");
    expect(record.retrievedAt).toBe("2020-01-01T00:00:00.000Z");
  });

  it("honors maxPages, maxRecords and rejects file urls", async () => {
    const capped = await scrape([url, url], { fetch: fixtureFetch, now: "2020-01-01T00:00:00.000Z", maxPages: 1, maxRecords: 1 });
    expect(capped.records).toHaveLength(1);
    const denied = await scrape(["file:///tmp/x.html"], { fetch: fixtureFetch, now: "2020-01-01T00:00:00.000Z" });
    expect(denied.records).toHaveLength(0);
    expect(denied.errors[0]?.class).toBe("network");
  });

  it("runs the advertised run and doctor endpoints deterministically", async () => {
    const ran = await run({ args: ["x"] });
    expect(ran.toolIds).toEqual(["doctor", "scrape", "crawl", "interact", "record", "replay", "mcp"]);
    const lines = await plugin.doctor({
      browserProbe: async (endpoint: string) => ({ available: false, endpoint, detail: "no browser (test probe)" }),
      // Injected: no default test may start a real ffmpeg.
      searchPath: () => "",
      ffmpegProbe: async () => {
        throw new Error("a default test tried to start a real ffmpeg");
      },
    });
    expect(lines.find((line) => line.check === "browser")?.status).toBe("missing");
    expect(lines.some((line) => line.status === "fail")).toBe(false);
  });
});
