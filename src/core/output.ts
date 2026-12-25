/** Craw-compatible dataset writer: stream.jsonl + CONTEXT/CARD/INPUT key-value files. */

import { stableStringify } from "./json.ts";
import type { JsonObject, PageRecord, ScrapeError } from "./types.ts";

export const STREAM_RELATIVE = "storage/datasets/default/stream.jsonl";
export const CONTEXT_RELATIVE = "storage/key_value_stores/default/CONTEXT.json";
export const CARD_RELATIVE = "storage/key_value_stores/default/CARD.json";
export const INPUT_RELATIVE = "storage/key_value_stores/default/INPUT.json";

const CONTEXT_RECORD_CAP = 20;
const CONTEXT_FIELD_MAX = 500;

export interface WriteDatasetOptions {
  outDir: string;
  records: readonly PageRecord[];
  errors?: readonly ScrapeError[];
  now: string;
  taskId: string;
  pluginId?: string;
  mode?: string;
  extractors?: string[];
  input?: JsonObject;
  perSource?: Record<string, number>;
}

export interface DatasetPaths {
  jsonl: string;
  context: string;
  card: string;
  input: string;
}

export async function writeDataset(options: WriteDatasetOptions): Promise<DatasetPaths> {
  const base = options.outDir.replace(/[\\/]+$/, "");
  const paths: DatasetPaths = {
    jsonl: STREAM_RELATIVE,
    context: CONTEXT_RELATIVE,
    card: CARD_RELATIVE,
    input: INPUT_RELATIVE,
  };

  const stream = options.records.map((record) => `${JSON.stringify(record)}\n`).join("");
  await Bun.write(`${base}/${paths.jsonl}`, stream);

  const errors: Record<string, string[]> = {};
  for (const error of options.errors ?? []) {
    const bucket = errors[error.class] ?? [];
    bucket.push(error.message);
    errors[error.class] = bucket.sort();
  }
  const context = {
    summary: {
      totalOutput: options.records.length,
      perSource: options.perSource ?? { kumo: options.records.length },
      errors,
      seenTruncated: false,
      finishedAt: options.now,
      ...(options.mode ? { mode: options.mode } : {}),
      ...(options.extractors ? { extractors: options.extractors } : {}),
    },
    records: options.records.slice(0, CONTEXT_RECORD_CAP).map((record) => ({
      ...record,
      text: record.text.slice(0, CONTEXT_FIELD_MAX),
    })),
  };
  await Bun.write(`${base}/${paths.context}`, `${stableStringify(context as unknown as JsonObject)}\n`);

  const status = options.records.length === 0 ? "error" : (options.errors?.length ?? 0) > 0 ? "partial" : "ok";
  const card = {
    taskId: options.taskId,
    status,
    filesChanged: [paths.input, paths.context, paths.jsonl, paths.card],
    verify: { notes: "local Kumo scrape" },
    outputs: paths,
  };
  await Bun.write(`${base}/${paths.card}`, `${stableStringify(card as unknown as JsonObject)}\n`);

  const input = {
    mode: options.mode ?? "scrape",
    startUrls: [],
    maxPages: 20,
    maxRecords: 50,
    ...(options.input ?? {}),
    plugin: options.pluginId ?? "kumo",
  };
  await Bun.write(`${base}/${paths.input}`, `${stableStringify(input)}\n`);
  return paths;
}
