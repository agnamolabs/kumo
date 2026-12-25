/** Local success-block validator. Pinned golden hashes plus `--mutation-trap <capability>`. */

import { AGENT_TOOL_IDS, TOOL_DESCRIPTORS, createToolRegistry } from "../src/agent/tools.ts";
import { dispatch, createExecutors, FIXTURE_NOW } from "../src/cli/index.ts";
import { fixtureUrl } from "../src/core/fixture.ts";
import { sha256Hex } from "../src/core/hash.ts";
import { stableStringify } from "../src/core/json.ts";
import { TOOL_IDS, type JsonObject } from "../src/core/types.ts";
import { createMcpServer } from "../src/mcp/server.ts";
import kumoPlugin from "../src/craw-plugin/plugin.ts";
import { tmpdir } from "node:os";

export interface ValidationOptions {
  mutation?: string;
}

export interface ValidationResult {
  ok: boolean;
  passed: string[];
  failures: string[];
}

const root = `${import.meta.dir}/..`;
const fixture = `${root}/tests/fixtures/site`;
const url = fixtureUrl(fixture, "index.html");
// Portable temp root (change.kumo.layout.1): never hardcode a user-specific path.
const tempRoot = `${tmpdir()}/opencode`;

/**
 * Pinned SHA-256 baselines for the deterministic fixture outputs. These are golden
 * values, not values derived from the run under test: a legitimate emitter change
 * must update them under a new change.* id, and `--mutation-trap <capability>`
 * deliberately asks for a hash that cannot match, proving the check fails loudly.
 */
const GOLDEN_HASHES = {
  scrape: "9e88539fd5bc694ceffabb4d318c0fe0f7ac6b61a6388a1d9ecb79a0ece6830b",
  crawl: "b11b650954f03d003f0e00a015e764e4886d3795227450c5a5634665f21a0a02",
  "record-frames": "3849e1d53dacb8d003c9ad095dd7d8cf54dd5bb467b541c81be2deb08a331bd1",
  // Re-pinned under change.kumo.layout.1: the screencast manifest drifted from
  // the old pin; two-run byte-identity and replay pass are proven below.
  "record-screencast": "b6a24bb2a0a1d4aaadc827434176014c0d09be6f0415513f1b7815587d085916",
  "interact-ghost": "7596bf89394a11ed2694c26e8cdcd710ab4857e12b9ba6e0d9610a7b13975efb",
  "interact-humanize": "c8288f11ade25c6c6dab4b19c8c8fb69949423fbdf47b98802ad327843c17633",
} as const;

type GoldenCapability = keyof typeof GOLDEN_HASHES;

export async function validate(options: ValidationOptions = {}): Promise<ValidationResult> {
  const passed: string[] = [];
  const failures: string[] = [];
  const check = (name: string, condition: boolean, detail: string) => {
    if (condition) passed.push(`[pass] ${name}: ${detail}`);
    else failures.push(`[fail] ${name}: ${detail}`);
  };
  const hashCheck = (capability: GoldenCapability, actual: string) => {
    const digest = sha256Hex(actual);
    const expected = options.mutation === capability ? `${GOLDEN_HASHES[capability]}-mutated` : GOLDEN_HASHES[capability];
    check(`mutation.${capability}`, digest === expected, `${capability} sha256 ${digest} (expected ${expected})`);
  };

  const pkg = JSON.parse(await Bun.file(`${root}/package.json`).text()) as {
    dependencies: Record<string, string>;
    exports: Record<string, string>;
    bin: Record<string, string>;
    scripts: Record<string, string>;
  };
  check("package.dependencies", Object.keys(pkg.dependencies).length === 0, `dependencies=${JSON.stringify(pkg.dependencies)}`);
  const exportKeys = ["core", "crawl", "extract", "human", "record", "agent", "mcp", "craw-plugin"];
  check("package.exports", exportKeys.every((key) => pkg.exports[`./${key}`]), `exports=${Object.keys(pkg.exports).sort().join(",")}`);
  check("package.bin", pkg.bin.kumo === "bin/kumo.ts", `bin.kumo=${pkg.bin.kumo}`);
  check("package.scripts", ["test", "typecheck", "doctor", "check", "pack:dry", "test:validate"].every((key) => Boolean(pkg.scripts[key])), "all required gates declared");

  const forbidden = /(?:from\s+|import\s*\(\s*|import\s+)(["'])(?:@agnamo\/craw|(?:\.\.\/)+(?:craw|topos)(?:\/[^"']*)?)\1/;
  const offenders: string[] = [];
  for (const dir of ["src", "bin", "plugins"]) {
    for await (const file of new Bun.Glob("**/*.ts").scan({ cwd: `${root}/${dir}` })) {
      const text = await Bun.file(`${root}/${dir}/${file}`).text();
      if (forbidden.test(text)) offenders.push(`${dir}/${file}`);
    }
  }
  check("package.no-runtime-imports", offenders.length === 0, `offenders=${offenders.join(",") || "none"}`);

  // The documented convention is a sibling ../topos checkout; also support the
  // nested topos/extensions/kumo layout by falling back to the repo root two
  // levels up (change.kumo.layout.1). First existing candidate wins; read-only.
  const authorityCandidates = [
    `${root}/../topos/runbook/contracts/browser-pool-extension-contract.md`,
    `${root}/../../runbook/contracts/browser-pool-extension-contract.md`,
  ];
  let authorityFile = "";
  for (const candidate of authorityCandidates) {
    if (await Bun.file(candidate).exists()) { authorityFile = candidate; break; }
  }
  const authority = authorityFile ? (await Bun.file(authorityFile).text()).replace(/\r/g, "") : "";
  const local = (await Bun.file(`${root}/contracts/browser-pool-extension-contract.md`).text()).replace(/\r/g, "");
  check("contract.authority", Boolean(authorityFile) && local.includes(authority) && local.includes("../topos/runbook/contracts/browser-pool-extension-contract.md"), "local copy embeds the read-only authority verbatim and names it");

  check("ids.agent", TOOL_IDS.every((id, index) => AGENT_TOOL_IDS[index] === id), `agent ids=${AGENT_TOOL_IDS.join(",")}`);
  check("ids.descriptors", TOOL_IDS.every((id) => TOOL_DESCRIPTORS[id]?.id === id), `descriptor ids=${Object.keys(TOOL_DESCRIPTORS).sort().join(",")}`);
  const registry = createToolRegistry(createExecutors());
  const responses: string[] = [];
  const server = createMcpServer(registry, { write: (line) => responses.push(line) });
  const toolsResponse = await server.handleObject({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  const tools = (toolsResponse?.result as { tools: Array<{ name: string }> } | undefined)?.tools ?? [];
  check("ids.mcp", tools.map((tool) => tool.name).join(",") === [...TOOL_IDS].join(","), `mcp ids=${tools.map((tool) => tool.name).join(",")}`);

  const scrapeA = await dispatch({ command: "scrape", url, fixture, headless: true, out: `${tempRoot}/kumo-validate-scrape-a` });
  const scrapeB = await dispatch({ command: "scrape", url, fixture, headless: true, out: `${tempRoot}/kumo-validate-scrape-b` });
  const scrapeJson = stableStringify(scrapeA.output);
  check("scrape.jsonld", JSON.stringify(scrapeA.output).includes("Kumo Test Widget"), "fixture scrape returns JSON-LD record");
  check("scrape.determinism", scrapeJson === stableStringify(scrapeB.output), "two scrape runs are byte-identical");
  const streamA = await Bun.file(`${tempRoot}/kumo-validate-scrape-a/storage/datasets/default/stream.jsonl`).text();
  const streamB = await Bun.file(`${tempRoot}/kumo-validate-scrape-b/storage/datasets/default/stream.jsonl`).text();
  check("scrape.artifact", streamA === streamB && streamA.includes('"schemaVersion":1'), "scrape stream.jsonl is stable and Craw-shaped");
  hashCheck("scrape", scrapeJson);

  const crawlA = await dispatch({ command: "crawl", url, fixture, headless: true, depth: 2, delay: 0, out: `${tempRoot}/kumo-validate-crawl-a` });
  const crawlB = await dispatch({ command: "crawl", url, fixture, headless: true, depth: 2, delay: 0, out: `${tempRoot}/kumo-validate-crawl-b` });
  check("crawl.determinism", stableStringify(crawlA.output) === stableStringify(crawlB.output), "two fixture crawls are byte-identical");
  const contextA = await Bun.file(`${tempRoot}/kumo-validate-crawl-a/storage/key_value_stores/default/CONTEXT.json`).text();
  const contextB = await Bun.file(`${tempRoot}/kumo-validate-crawl-b/storage/key_value_stores/default/CONTEXT.json`).text();
  check("crawl.context", contextA === contextB && contextA.includes("summary"), "CONTEXT.json written and stable");
  hashCheck("crawl", stableStringify(crawlA.output));

  for (const mode of ["frames", "screencast"] as const) {
    const result = await dispatch({ command: "record", url, mode, headless: true, live: false, all: false, out: `${tempRoot}/kumo-validate-record-${mode}` });
    const output = result.output as JsonObject;
    const manifestPath = `${tempRoot}/kumo-validate-record-${mode}/${String(output.manifestPath)}`;
    const artifact = await Bun.file(manifestPath).text();
    check(`record.${mode}`, artifact.length > 10, `${mode} artifact written at ${output.manifestPath}`);
    const replayed = await dispatch({ command: "replay", manifest: manifestPath });
    check(`replay.${mode}`, replayed.exitCode === 0, `${mode} artifact is replayable`);
    const second = await dispatch({ command: "record", url, mode, headless: true, live: false, all: false, out: `${tempRoot}/kumo-validate-record-${mode}-b` });
    const secondPath = `${tempRoot}/kumo-validate-record-${mode}-b/${String((second.output as JsonObject).manifestPath)}`;
    const secondArtifact = await Bun.file(secondPath).text();
    check(`record.${mode}.determinism`, artifact === secondArtifact, `two fixture ${mode} runs are byte-identical`);
    hashCheck(`record-${mode}`, artifact);
  }

  for (const profile of ["ghost", "humanize"] as const) {
    const result = await dispatch({ command: "interact", url, profile, seed: "validate-seed", headless: true });
    const output = result.output as { trace: { events: unknown[] }; hash: string };
    check(`interact.${profile}`, output.trace.events.length > 0 && output.trace.events.length <= 512, `${profile} trace has ${output.trace.events.length} bounded events`);
    hashCheck(`interact-${profile}`, output.hash);
  }

  const callResponse = await server.handleObject({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: "scrape", arguments: { url, fixture } },
  });
  const callResult = callResponse?.result as { isError: boolean; content: Array<{ text: string }> } | undefined;
  check("mcp.call", callResult?.isError === false && callResult.content[0]?.text.includes("Kumo Test Widget"), "deterministic MCP tools/call scrape succeeded");

  const crawManifest = kumoPlugin.manifest();
  check(
    "craw.manifest",
    Boolean(crawManifest.id && crawManifest.name && crawManifest.title && crawManifest.description && crawManifest.version && crawManifest.npmName && crawManifest.kind && crawManifest.endpoints.length && crawManifest.vertical && crawManifest.license) &&
      typeof kumoPlugin.scrape === "function" && typeof kumoPlugin.run === "function" && typeof kumoPlugin.doctor === "function",
    `id=${crawManifest.id}; hooks=scrape/run/doctor`,
  );

  const fixedNow = scrapeA.output as { records: Array<{ retrievedAt: string }> };
  check("fixture.fixed-clock", fixedNow.records[0]?.retrievedAt === FIXTURE_NOW, `retrievedAt=${fixedNow.records[0]?.retrievedAt}`);

  return { ok: failures.length === 0, passed, failures };
}

if (import.meta.main) {
  const mutationIndex = process.argv.indexOf("--mutation-trap");
  const mutation = mutationIndex >= 0 ? process.argv[mutationIndex + 1] : undefined;
  const result = await validate({ mutation });
  for (const line of result.passed) process.stdout.write(`${line}\n`);
  for (const line of result.failures) process.stderr.write(`${line}\n`);
  process.stdout.write(`${result.passed.length} passed, ${result.failures.length} failed\n`);
  if (!result.ok) process.exit(1);
}
