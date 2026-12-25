// Pure scanners: every function takes a path -> text map and returns sorted records.
// No filesystem, clock, randomness, network or environment access. Safe to unit test.
import type {
  BlobRecord, CommandRecord, DocRecord, FeatureRecord, FileMap, FunctionRecord,
  GapRecord, Inventory, SuccessRecord, TestMatrixRow, TestRecord,
} from "./types.ts";
import { sortedKeys } from "./files.ts";

export const TEXT = (text: string): string => text.replace(/\r\n/g, "\n");

export function lineAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) if (text[i] === "\n") line++;
  return line;
}

function stableSort<T>(items: T[], key: (item: T) => string): T[] {
  return items.sort((a, b) => {
    const left = key(a), right = key(b);
    return left < right ? -1 : left > right ? 1 : 0;
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Exported TS functions and arrow constants. */
export function collectFunctions(files: FileMap): FunctionRecord[] {
  const out: FunctionRecord[] = [];
  for (const file of sortedKeys(files)) {
    if (!/\.tsx?$/.test(file)) continue;
    const text = TEXT(files[file]);
    const patterns: RegExp[] = [
      /(?:^|\n)[ \t]*(?:export[ \t]+)?(?:default[ \t]+)?(?:async[ \t]+)?function[ \t]+([A-Za-z_$][\w$]*)[ \t]*\(([^)]*)\)/g,
      /(?:^|\n)[ \t]*export[ \t]+(?:const|let|var)[ \t]+([A-Za-z_$][\w$]*)[ \t]*=[ \t]*(?:async[ \t]*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)[ \t]*(?::[^=]+)?=>/g,
    ];
    for (const re of patterns) {
      re.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = re.exec(text))) {
        const name = match[1];
        if (!name) continue;
        out.push({
          id: `${file}#${name}`,
          file,
          line: lineAt(text, match.index + match[0].indexOf(name)),
          name,
          exported: match[0].includes("export"),
          signature: (match[0].split("\n").pop() ?? "").trim().slice(0, 240),
        });
      }
    }
  }
  return stableSort(out, (record) => record.id);
}

/** Stable command ids from CLI dispatch, TOOL_IDS and the registry commands section. */
export function collectCommands(files: FileMap): CommandRecord[] {
  const seen = new Map<string, CommandRecord>();
  for (const file of sortedKeys(files)) {
    if (!/\.tsx?$/.test(file)) continue;
    const text = TEXT(files[file]);
    const cases = /\bcase\s+"([a-z][\w.-]*)"/g;
    let match: RegExpExecArray | null;
    while ((match = cases.exec(text))) {
      const id = match[1];
      seen.set(`${id}@${file}`, { id, file, line: lineAt(text, match.index), source: file });
    }
    const ids = /\bTOOL_IDS\s*=\s*\[([^\]]*)\]/g;
    while ((match = ids.exec(text))) {
      for (const quoted of match[1].matchAll(/["']([a-z][\w.-]*)["']/g)) {
        const id = quoted[1];
        if (!seen.has(`${id}@${file}`)) {
          seen.set(`${id}@${file}`, { id, file, line: lineAt(text, match.index), source: file });
        }
      }
    }
  }
  for (const file of sortedKeys(files)) {
    if (!file.endsWith(".json")) continue;
    let parsed: unknown;
    try { parsed = JSON.parse(files[file]); } catch { continue; }
    if (!isObject(parsed) || !isObject(parsed.commands)) continue;
    for (const id of Object.keys(parsed.commands).sort()) {
      const key = `${id}@${file}`;
      if (!seen.has(key)) seen.set(key, { id, file, line: 1, source: file });
    }
  }
  return stableSort([...seen.values()], (record) => `${record.id}@${record.file}`);
}

/** Everything the Kumo registry declares as a user-visible feature. */
export function collectFeatures(files: FileMap): FeatureRecord[] {
  const out: FeatureRecord[] = [];
  for (const file of sortedKeys(files)) {
    if (!file.endsWith(".json")) continue;
    let parsed: unknown;
    try { parsed = JSON.parse(files[file]); } catch { continue; }
    if (!isObject(parsed)) continue;
    const groups: Array<[string, unknown]> = [
      ["surface", parsed.surfaces], ["node", parsed.nodes], ["tool", parsed.tools],
    ];
    for (const [group, table] of groups) {
      if (!isObject(table)) continue;
      for (const id of Object.keys(table).sort()) {
        const row = isObject(table[id]) ? table[id] as Record<string, unknown> : {};
        out.push({
          id,
          title: typeof row.label === "string" ? row.label : id,
          group,
          source: file,
          capabilities: Array.isArray(row.capabilities) ? [...row.capabilities].sort() : [],
          permissions: Array.isArray(row.permissions) ? [...row.permissions].sort() : [],
          tests: [],
        });
      }
    }
  }
  return stableSort(out, (record) => `${record.group}:${record.id}`);
}

export function collectDocs(files: FileMap): DocRecord[] {
  const out: DocRecord[] = [];
  for (const file of sortedKeys(files)) {
    if (!/\.(md|csv)$/.test(file)) continue;
    const text = TEXT(files[file]);
    const headings = [...text.matchAll(/^#{1,6}[ \t]+(.+?)\s*$/gm)].map((match) => match[1].trim());
    const links = [...text.matchAll(/\]\(([^)]+)\)/g)]
      .map((match) => match[1].split("#")[0])
      .filter(Boolean);
    const todo = (text.match(/\b(?:TODO|FIXME|XXX)\b/g) ?? []).length;
    out.push({
      path: file,
      title: headings[0] || file.split("/").pop() || file,
      lines: text.split("\n").length,
      headings,
      todo,
      links: [...new Set(links)].sort(),
    });
  }
  return stableSort(out, (record) => record.path);
}

/** Spine blob shape summary: top-level keys, declared ids and parse status. */
export function collectBlobs(files: FileMap, kind: "spine"): BlobRecord[] {
  const out: BlobRecord[] = [];
  for (const file of sortedKeys(files)) {
    if (kind !== "spine") continue;
    const inSpine = /(^|\/)spine(\/|\.|$)|docs\/registry\.kumo\.json$/.test(file);
    if (!inSpine) continue;
    const text = files[file];
    const record: BlobRecord = {
      path: file,
      format: file.endsWith(".json") ? "json" : /\.ya?ml$/.test(file) ? "yaml" : "text",
      keys: [],
      sources: [],
    };
    if (record.format === "json") {
      try {
        const parsed = JSON.parse(text);
        record.keys = isObject(parsed) ? Object.keys(parsed).sort() : [];
        if (isObject(parsed)) {
          const ids: string[] = [];
          for (const section of ["surfaces", "nodes", "tools", "commands"]) {
            const table = parsed[section];
            if (isObject(table)) ids.push(...Object.keys(table));
          }
          record.sources = [...new Set(ids)].sort();
        }
      } catch (error) {
        record.parseError = String(error);
      }
    } else {
      record.keys = [...new Set([...text.matchAll(/^([A-Za-z_][\w-]*):/gm)].map((match) => match[1]))].sort();
      record.sources = [...new Set([...text.matchAll(/^\s+-\s+([^\s#]+)/gm)].map((match) => match[1]))].sort();
    }
    out.push(record);
  }
  return stableSort(out, (record) => record.path);
}

export function collectTests(files: FileMap): TestRecord[] {
  const out: TestRecord[] = [];
  for (const file of sortedKeys(files)) {
    if (!/\.(test|spec)\.tsx?$/.test(file)) continue;
    const text = TEXT(files[file]);
    const suiteRe = /\b(?:describe|suite)\(\s*(['"`])(.+?)\1/g;
    const testRe = /\b(?:it|test)\(\s*(['"`])(.+?)\1/g;
    const suites: Array<{ name: string; start: number; end: number }> = [];
    let match: RegExpExecArray | null;
    while ((match = suiteRe.exec(text))) {
      const open = text.indexOf("{", match.index + match[0].length);
      let depth = 0;
      let end = text.length;
      for (let i = open; i < text.length && open >= 0; i++) {
        if (text[i] === "{") depth++;
        else if (text[i] === "}") {
          depth--;
          if (depth === 0) { end = i; break; }
        }
      }
      suites.push({ name: match[2], start: match.index, end });
    }
    testRe.lastIndex = 0;
    while ((match = testRe.exec(text))) {
      const suite = suites.find((item) => match!.index >= item.start && match!.index <= item.end);
      const name = match[2];
      out.push({
        id: suite ? `${suite.name} > ${name}` : name,
        suite: suite?.name ?? file,
        name,
        file,
        line: lineAt(text, match.index),
      });
    }
  }
  return stableSort(out, (record) => `${record.id}@${record.file}`);
}

/** Explicit success statements from docs plus every deterministic test. */
export function collectSuccess(files: FileMap, tests: TestRecord[]): SuccessRecord[] {
  const out: SuccessRecord[] = [];
  const re = /(?:definition of success|acceptance criteria|success criteria|must always|shall always|do not|never)\s*:?\s*(.+)$/i;
  for (const file of sortedKeys(files)) {
    if (!/\.(md|csv)$/.test(file)) continue;
    TEXT(files[file]).split("\n").forEach((line, index) => {
      const match = line.match(re);
      if (!match) return;
      const statement = match[0].replace(/^[-*>#\s]+/, "").trim().slice(0, 240);
      if (statement.length < 8) return;
      out.push({ id: `${file}:${index + 1}`, source: "doc", statement, file, line: index + 1 });
    });
  }
  for (const test of tests) {
    out.push({ id: `test:${test.file}:${test.line}`, source: "test", statement: test.id, file: test.file, line: test.line });
  }
  return stableSort(out, (record) => `${record.source}:${record.id}`);
}

function covered(text: string, ids: string[]): boolean {
  const lower = text.toLowerCase();
  return ids.some((id) => lower.includes(id.toLowerCase()));
}

export function buildTestMatrix(inventory: Inventory, testText: string, files: FileMap = {}): TestMatrixRow[] {
  const names = inventory.tests.map((test) => test.id);
  const codeText = sortedKeys(files)
    .filter((file) => /\.tsx?$/.test(file) && !/\.(test|spec)\./.test(file))
    .map((file) => files[file])
    .join("\n");
  const isPlanned = (id: string): boolean => !codeText.includes(id);
  const row = (value: Omit<TestMatrixRow, "status">, plannable = false): TestMatrixRow => ({
    ...value,
    status: value.covered ? "covered" : plannable && isPlanned(value.id) ? "planned" : "untested",
  });
  const rows: TestMatrixRow[] = [];
  for (const fn of inventory.functions) {
    rows.push(row({
      id: fn.id,
      kind: "function",
      source: fn.file,
      tests: names.filter((name) => covered(name, [fn.name])),
      covered: covered(testText, [fn.name]),
    }));
  }
  for (const feature of inventory.features) {
    rows.push(row({
      id: feature.id,
      kind: "feature",
      source: feature.source,
      tests: names.filter((name) => covered(name, [feature.id, feature.title])),
      covered: covered(testText, [feature.id, feature.title]),
    }, true));
  }
  for (const command of inventory.commands) {
    rows.push(row({
      id: command.id,
      kind: "command",
      source: command.source,
      tests: names.filter((name) => covered(name, [command.id])),
      covered: covered(testText, [command.id]),
    }, true));
  }
  return stableSort(rows, (value) => `${value.kind}:${value.id}`)
    .map((value) => ({ ...value, tests: [...new Set(value.tests)].sort() }));
}

export function buildInventory(files: FileMap, expectedDocs: string[] = []): Inventory {
  const tests = collectTests(files);
  const testText = sortedKeys(files)
    .filter((file) => /\.(test|spec)\./.test(file))
    .map((file) => files[file])
    .join("\n");
  const features = collectFeatures(files);
  const functions = collectFunctions(files);
  const commands = collectCommands(files);
  const docs = collectDocs(files);
  const spine = collectBlobs(files, "spine");
  const missing = expectedDocs.filter((path) => !docs.some((doc) => doc.path.toLowerCase() === path.toLowerCase()));
  const gaps: GapRecord[] = missing.map((path) => ({
    kind: "missing-doc",
    id: path,
    detail: `Expected document ${path} was not found`,
  }));
  if (!spine.length) {
    gaps.push({ kind: "missing-blob", id: "spine", detail: "No spine blobs found" });
  }
  const inventory: Inventory = {
    schema: 1,
    generator: "oujiji",
    project: "kumo",
    functions,
    features: features.map((feature) => ({
      ...feature,
      tests: tests.filter((test) => covered(test.id, [feature.id, feature.title])).map((test) => test.id),
    })),
    commands,
    docs,
    spine,
    tests,
    definitionsOfSuccess: collectSuccess(files, tests),
    gaps: stableSort(gaps, (gap) => `${gap.kind}:${gap.id}`),
    counts: {},
  };
  const matrix = buildTestMatrix(inventory, testText, files);
  inventory.counts = {
    functions: functions.length,
    features: features.length,
    commands: commands.length,
    docs: docs.length,
    spineBlobs: spine.length,
    tests: tests.length,
    successCriteria: inventory.definitionsOfSuccess.length,
    coverageGaps: matrix.filter((row) => row.status === "untested").length,
    planned: matrix.filter((row) => row.status === "planned").length,
    gaps: inventory.gaps.length,
  };
  return inventory;
}
