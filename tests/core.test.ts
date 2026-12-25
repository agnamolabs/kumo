import { describe, expect, it } from "bun:test";
import { tmpdir } from "node:os";
import { CdpClient, type CdpTransport } from "../src/core/browser.ts";
import { runDoctor, doctorExitCode, formatDoctor } from "../src/core/doctor.ts";
import { createFixtureFetch, FIXTURE_ORIGIN, fixtureUrl } from "../src/core/fixture.ts";
import { canonicalUrlForPageId, pageRecordId, sha256Hex } from "../src/core/hash.ts";
import { writeDataset } from "../src/core/output.ts";
import { actionabilityFailures, PageSession } from "../src/core/page.ts";
import { RequestQueue } from "../src/core/queue.ts";
import { Scheduler } from "../src/core/scheduler.ts";
import type { ClockLike, JsonObject, PageRecord } from "../src/core/types.ts";

class FakeClock implements ClockLike {
  time = 0;
  now(): number { return this.time; }
  async sleep(ms: number): Promise<void> { this.time += ms; }
}

function record(url: string, text = "body"): PageRecord {
  return {
    schemaVersion: 1,
    id: pageRecordId(url),
    url,
    title: "Fixture",
    text,
    kind: "Page",
    extractedBy: "excerpt",
    terms: "public-page",
    retrievedAt: "2020-01-01T00:00:00.000Z",
  };
}

describe("test.core.hash", () => {
  it("matches known SHA-256 vectors without node:crypto", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("canonicalizes URLs for stable page ids", () => {
    expect(canonicalUrlForPageId("http://localhost:41737/a/?q=1#x")).toBe("http://localhost:41737/a");
    expect(pageRecordId(`${FIXTURE_ORIGIN}index.html?q=1#top`)).toBe(pageRecordId(`${FIXTURE_ORIGIN}index.html`));
  });
});

describe("test.core.fixture", () => {
  it("maps the fixed local origin to fixture files", async () => {
    const fetchFixture = createFixtureFetch("tests/fixtures/site");
    const url = fixtureUrl("tests/fixtures/site", "index.html");
    const response = await fetchFixture(url);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Kumo Test Widget");
    expect(response.headers.get("content-type")).toContain("text/html");
  });

  it("rejects external origins and traversal", async () => {
    const fetchFixture = createFixtureFetch("tests/fixtures/site");
    expect((await fetchFixture("https://example.com/")).status).toBe(400);
    expect((await fetchFixture(`${FIXTURE_ORIGIN}..%2Fsecret`)).status).toBe(400);
    expect((await fetchFixture(`${FIXTURE_ORIGIN}missing.html`)).status).toBe(404);
  });
});

describe("test.core.doctor", () => {
  // Nothing in a default test may start a real program: ffmpeg is not looked up and any attempt to probe it fails the test.
  const noRealFfmpeg = { searchPath: () => "", ffmpegProbe: async (): Promise<string> => { throw new Error("a default test tried to start a real ffmpeg"); } };

  it("reports missing browser without failing when a fixture is present", async () => {
    const lines = await runDoctor({
      fixtureDir: "tests/fixtures/site",
      browserProbe: async (endpoint) => ({ available: false, endpoint, detail: "no browser (fixture probe)" }),
      ...noRealFfmpeg,
    });
    expect(lines.find((line) => line.check === "browser")?.status).toBe("missing");
    expect(lines.find((line) => line.check === "fixture")?.status).toBe("pass");
    expect(lines.find((line) => line.check === "package")?.status).toBe("pass");
    expect(doctorExitCode(lines)).toBe(0);
    expect(formatDoctor(lines)).toContain("[missing] browser");
  });

  it("fails when a runtime dependency is declared", async () => {
    const root = `${tmpdir()}/opencode/kumo-bad-package`;
    await Bun.write(`${root}/package.json`, JSON.stringify({ dependencies: { playwright: "1.0.0" } }));
    const lines = await runDoctor({
      rootDir: root,
      browserProbe: async (endpoint) => ({ available: true, endpoint, detail: "stub" }),
      ...noRealFfmpeg,
    });
    expect(lines.find((line) => line.check === "package")?.status).toBe("fail");
  });
});

describe("test.core.queue", () => {
  it("deduplicates canonically and orders by depth then url", () => {
    const queue = new RequestQueue({ maxPages: 10 });
    expect(queue.add(`${FIXTURE_ORIGIN}?x=1`)).toBe(true);
    expect(queue.add(FIXTURE_ORIGIN)).toBe(false);
    expect(queue.add(`${FIXTURE_ORIGIN}b.html`)).toBe(true);
    expect(queue.add(`${FIXTURE_ORIGIN}a.html`)).toBe(true);
    expect(queue.add("file:///tmp/x")).toBe(false);
    expect(queue.next()?.url).toBe(FIXTURE_ORIGIN);
    expect(queue.next()?.url).toBe(`${FIXTURE_ORIGIN}a.html`);
    expect(queue.next()?.url).toBe(`${FIXTURE_ORIGIN}b.html`);
    const restored = RequestQueue.fromCheckpoint(queue.toCheckpoint(), 10);
    expect(restored.visited()).toEqual(queue.visited());
  });
});

describe("test.core.scheduler", () => {
  it("applies per-domain delay on the injected clock and preserves input order", async () => {
    const clock = new FakeClock();
    const scheduler = new Scheduler({ clock, delayMs: 100, concurrency: 2 });
    const results = await scheduler.run([
      { url: `${FIXTURE_ORIGIN}a`, run: async () => "a" },
      { url: `${FIXTURE_ORIGIN}b`, run: async () => "b" },
    ]);
    expect(results.map((result) => result.value)).toEqual(["a", "b"]);
    expect(clock.now()).toBe(100);
  });
});

describe("test.core.page", () => {
  it("enforces strict actionability semantics", () => {
    const base = { visible: true, stable: true, receivesEvents: true, enabled: true, inert: false };
    expect(actionabilityFailures(base, "click")).toEqual([]);
    expect(actionabilityFailures({ ...base, visible: false, inert: true }, "click")).toEqual(["not-inert", "visible"]);
    expect(actionabilityFailures(base, "fill")).toEqual(["editable"]);
  });

  it("re-resolves strict locators and dispatches CDP input", async () => {
    const sent: Array<{ id: number; method: string; params: JsonObject }> = [];
    let respond: ((payload: JsonObject) => void) | undefined;
    const transport: CdpTransport = {
      send: async (id, method, params) => {
        sent.push({ id, method, params });
        queueMicrotask(() => {
          const expression = String(params.expression ?? "");
          const value = expression.includes("length") ? 1 : expression.includes("textContent") ? "hi" : 42;
          respond?.({ id, result: { result: { value } } });
        });
      },
      close: async () => {},
      on: (event, handler) => {
        if (event === "message") respond = handler;
      },
    };
    const page = new PageSession(new CdpClient(transport));
    expect(await page.count("h1")).toBe(1);
    expect(await page.text("h1")).toBe("hi");
    await page.dispatchMouse("mouseMoved", 10, 20);
    expect(sent.at(-1)?.method).toBe("Input.dispatchMouseEvent");
    await expect(page.evaluate("1")).resolves.toEqual(42);
  });
});

describe("test.core.output", () => {
  it("writes Craw-compatible deterministic artifacts with caps", async () => {
    const root = `${tmpdir()}/opencode/kumo-dataset-probe`;
    const records = Array.from({ length: 25 }, (_, i) => record(`${FIXTURE_ORIGIN}p${i}.html`, "x".repeat(600)));
    const paths = await writeDataset({ outDir: root, records, now: "2020-01-01T00:00:00.000Z", taskId: "kumo:scrape" });
    const jsonl = await Bun.file(`${root}/${paths.jsonl}`).text();
    const context = JSON.parse(await Bun.file(`${root}/${paths.context}`).text());
    const card = JSON.parse(await Bun.file(`${root}/${paths.card}`).text());
    const input = JSON.parse(await Bun.file(`${root}/${paths.input}`).text());
    expect(jsonl.split("\n").filter(Boolean)).toHaveLength(25);
    expect(context.summary.totalOutput).toBe(25);
    expect(context.records).toHaveLength(20);
    expect(context.records[0].text).toHaveLength(500);
    expect(card.verify.notes).toBe("local Kumo scrape");
    expect(card.outputs.jsonl).toBe(paths.jsonl);
    expect(input.plugin).toBe("kumo");

    const second = await writeDataset({ outDir: `${root}2`, records, now: "2020-01-01T00:00:00.000Z", taskId: "kumo:scrape" });
    expect(await Bun.file(`${root}2/${second.jsonl}`).text()).toBe(jsonl);
    expect(await Bun.file(`${root}2/${second.context}`).text()).toBe(await Bun.file(`${root}/${paths.context}`).text());
  });
});
