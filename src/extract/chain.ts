/**
 * Ordered, deterministic extraction chain with provenance.
 *
 * Reimplements documented ideas from Firecrawl's structured-data precedence
 * (firecrawl/firecrawl, AGPL-3.0 -- documented behavior only, no code copied),
 * Craw's local JSON-LD/embedded/RSS chain (MIT -- behavior only) and Scrapling's
 * feed-style discovery (BSD-3-Clause -- behavior only). Every source is parsed
 * locally; there are no model calls and no network access.
 */

import { pageRecordId } from "../core/hash.ts";
import type { ExtractedBy, JsonObject, JsonValue, PageRecord } from "../core/types.ts";
import {
  attr,
  findAll,
  parseHtml,
  textContent,
  type DocumentModel,
  type ElementNode,
  type HtmlNode,
} from "./html.ts";
import { htmlToMarkdown } from "./markdown.ts";
import { validateSchema } from "./schema.ts";

export type ExtractionSource = "jsonld" | "microdata" | "rdfa" | "embedded" | "rss" | "excerpt";

export interface ExtractionResult {
  fields: JsonObject;
  source: ExtractionSource;
  provenance: string[];
  text: string;
  title: string;
}

export interface ExtractChainInput {
  url: string;
  html: string;
  now?: string;
  schema?: JsonObject;
}

export interface ExtractPageRecordInput {
  url: string;
  html: string;
  now: string;
  schema?: JsonObject;
}

export interface PageRecordExtraction {
  record: PageRecord;
  extraction: ExtractionResult;
  schemaErrors: string[];
}

interface Candidate {
  source: ExtractionSource;
  rank: number;
  fields: JsonObject;
  provenance: string[];
}

const SOURCE_RANK: Record<ExtractionSource, number> = {
  jsonld: 0,
  microdata: 1,
  rdfa: 2,
  embedded: 3,
  rss: 4,
  excerpt: 5,
};

const EMBEDDED_IDS = [
  "__NEXT_DATA__", "__NUXT_DATA__", "__NUXT__", "__APOLLO_STATE__",
  "__REDUX_STATE__", "__PRELOADED_STATE__", "__remixContext",
];

const EMBEDDED_GLOBALS = [
  "__NEXT_DATA__", "__NUXT__", "__APOLLO_STATE__", "__REDUX_STATE__",
  "__PRELOADED_STATE__", "__remixContext",
];

function allElements(root: HtmlNode): ElementNode[] {
  const out: ElementNode[] = [];
  const visit = (node: HtmlNode): void => {
    if (node.type !== "element") return;
    out.push(node);
    for (const child of node.children) visit(child);
  };
  visit(root);
  return out;
}

function cleanText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function nameOf(fields: JsonObject): string {
  const value = fields.name;
  return typeof value === "string" ? value.trim() : "";
}

function normalizeKind(raw: unknown): string {
  const value = Array.isArray(raw) ? raw.find((item) => typeof item === "string") : raw;
  if (typeof value !== "string" || !value.trim()) return "Page";
  const leaf = value.trim().split(/[/\\]/).pop() ?? value.trim();
  if (leaf === "Product" || leaf === "Person" || leaf === "Article" || leaf === "Item" || leaf === "Page") {
    return leaf;
  }
  if (/product|offer|sku/i.test(leaf)) return "Product";
  if (/person|human|profile/i.test(leaf)) return "Person";
  if (/article|news|blog|post/i.test(leaf)) return "Article";
  return "Item";
}

/** Promote schema.org offer prices to top-level scalar fields when absent. */
function flattenOffers(input: JsonObject): JsonObject {
  const out: JsonObject = { ...input };
  const offers = input.offers;
  if (offers && typeof offers === "object" && !Array.isArray(offers)) {
    const offer = offers as JsonObject;
    if (out.price === undefined && typeof offer.price === "string") out.price = offer.price;
    if (out.priceCurrency === undefined && typeof offer.priceCurrency === "string") {
      out.priceCurrency = offer.priceCurrency;
    }
  }
  return out;
}

function withNameFromHeadline(fields: JsonObject): void {
  if (typeof fields.name !== "string" && typeof fields.headline === "string") {
    fields.name = fields.headline;
  }
}

function jsonLdObjects(value: JsonValue): JsonObject[] {
  const out: JsonObject[] = [];
  const visit = (current: JsonValue): void => {
    if (Array.isArray(current)) {
      for (const item of current) visit(item);
      return;
    }
    if (!current || typeof current !== "object") return;
    const object = current as JsonObject;
    if (object["@graph"] !== undefined) visit(object["@graph"]);
    if (typeof object.name === "string" || object["@type"] !== undefined) out.push(object);
  };
  visit(value);
  return out;
}

function jsonLdCandidates(doc: DocumentModel): Candidate[] {
  const out: Candidate[] = [];
  const scripts = findAll(doc.root, "script").filter((script) => /ld\+json/i.test(attr(script, "type")));
  for (const script of scripts) {
    let parsed: JsonValue;
    try {
      parsed = JSON.parse(textContent(script)) as JsonValue;
    } catch {
      continue;
    }
    for (const object of jsonLdObjects(parsed)) {
      const fields = flattenOffers(object);
      const kind = normalizeKind(object["@type"]);
      withNameFromHeadline(fields);
      fields["@type"] = kind;
      out.push({ source: "jsonld", rank: SOURCE_RANK.jsonld, fields, provenance: ["jsonld", `@type=${kind}`] });
    }
  }
  return out;
}

function propertyValue(element: ElementNode): string {
  for (const name of ["content", "datetime", "value", "href", "src"]) {
    const value = attr(element, name);
    if (value) return value;
  }
  return cleanText(textContent(element));
}

function microdataCandidates(doc: DocumentModel): Candidate[] {
  const out: Candidate[] = [];
  const scopes = allElements(doc.root).filter((element) => "itemscope" in element.attrs);
  for (const scope of scopes) {
    const itemtype = attr(scope, "itemtype");
    const kind = normalizeKind(itemtype.split("/").pop() ?? itemtype);
    const fields: JsonObject = {};
    const visit = (node: ElementNode): void => {
      if (node !== scope && "itemscope" in node.attrs) return;
      const property = attr(node, "itemprop");
      if (property) {
        const value = propertyValue(node);
        if (value && !(property in fields)) fields[property] = value;
      }
      for (const child of node.children) {
        if (child.type === "element") visit(child);
      }
    };
    visit(scope);
    if (Object.keys(fields).length === 0 && !itemtype) continue;
    withNameFromHeadline(fields);
    fields["@type"] = kind;
    out.push({
      source: "microdata",
      rank: SOURCE_RANK.microdata,
      fields,
      provenance: ["microdata", itemtype ? `itemtype=${kind}` : "itemscope"],
    });
  }
  return out;
}

function rdfaCandidates(doc: DocumentModel): Candidate[] {
  const out: Candidate[] = [];
  const scopes = allElements(doc.root).filter((element) => attr(element, "typeof") !== "");
  for (const scope of scopes) {
    const typeofValue = attr(scope, "typeof");
    const vocab = attr(scope, "vocab");
    const kind = normalizeKind(typeofValue.split(/\s+/).pop() ?? typeofValue);
    const fields: JsonObject = {};
    const visit = (node: ElementNode): void => {
      if (node !== scope && attr(node, "typeof") !== "") return;
      const property = attr(node, "property");
      if (property) {
        const value = propertyValue(node);
        if (value && !(property in fields)) fields[property] = value;
      }
      for (const child of node.children) {
        if (child.type === "element") visit(child);
      }
    };
    visit(scope);
    if (Object.keys(fields).length === 0 && !typeofValue) continue;
    withNameFromHeadline(fields);
    fields["@type"] = kind;
    const detail = typeofValue ? `typeof=${kind}` : vocab ? `vocab=${vocab}` : "rdfa";
    out.push({ source: "rdfa", rank: SOURCE_RANK.rdfa, fields, provenance: ["rdfa", detail] });
  }
  return out;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findRecordObject(value: JsonValue): JsonObject | null {
  const queue: JsonValue[] = [value];
  while (queue.length > 0) {
    const current = queue.shift() as JsonValue;
    if (Array.isArray(current)) {
      queue.push(...current);
      continue;
    }
    if (!current || typeof current !== "object") continue;
    const object = current as JsonObject;
    if (typeof object.name === "string" && object.name.trim()) return object;
    for (const nested of Object.values(object)) {
      if (nested && typeof nested === "object") queue.push(nested);
    }
  }
  return null;
}

function hasProductSignals(fields: JsonObject): boolean {
  return "sku" in fields || "price" in fields || "offers" in fields;
}

function embeddedCandidates(doc: DocumentModel): Candidate[] {
  const out: Candidate[] = [];
  const scripts = allElements(doc.root).filter((element) => element.tag === "script");

  for (const script of scripts) {
    const id = attr(script, "id");
    const type = attr(script, "type");
    if (/ld\+json/i.test(type)) continue;
    const raw = textContent(script).trim();
    if (!raw) continue;

    let parsed: JsonValue | null = null;
    let label = "";
    if (EMBEDDED_IDS.includes(id) || /json/i.test(type)) {
      try {
        parsed = JSON.parse(raw) as JsonValue;
        label = id || type;
      } catch {
        parsed = null;
      }
    }
    if (parsed === null) {
      for (const globalName of EMBEDDED_GLOBALS) {
        const marker = new RegExp(`window\\.${escapeRegExp(globalName)}\\s*=\\s*`).exec(raw);
        if (!marker) continue;
        const start = raw.indexOf("{", marker.index + marker[0].length);
        const end = raw.lastIndexOf("}");
        if (start === -1 || end <= start) continue;
        try {
          parsed = JSON.parse(raw.slice(start, end + 1)) as JsonValue;
          label = globalName;
          break;
        } catch {
          parsed = null;
        }
      }
    }
    if (parsed === null) continue;

    const record = findRecordObject(parsed);
    if (!record) continue;
    const fields = flattenOffers(record);
    const kind = normalizeKind(
      fields["@type"] ?? fields.type ?? (hasProductSignals(fields) ? "Product" : "Item"),
    );
    withNameFromHeadline(fields);
    fields["@type"] = kind;
    out.push({
      source: "embedded",
      rank: SOURCE_RANK.embedded,
      fields,
      provenance: ["embedded", `script=${label || "json"}`],
    });
  }
  return out;
}

function rssCandidates(doc: DocumentModel): Candidate[] {
  const out: Candidate[] = [];
  const items = allElements(doc.root).filter(
    (element) => element.tag === "item" || element.tag === "entry",
  );
  for (const item of items) {
    const fields: JsonObject = {};
    for (const child of item.children) {
      if (child.type !== "element") continue;
      const key = child.tag === "title" ? "name" : child.tag;
      const value = cleanText(textContent(child));
      if (value && !(key in fields)) fields[key] = value;
    }
    if (!nameOf(fields)) continue;
    fields["@type"] = "Article";
    out.push({ source: "rss", rank: SOURCE_RANK.rss, fields, provenance: ["rss", "item"] });
  }
  if (out.length > 0) return out;

  for (const channel of allElements(doc.root).filter((element) => element.tag === "channel")) {
    const title = findAll(channel, "title")[0];
    const value = title ? cleanText(textContent(title)) : "";
    if (!value) continue;
    out.push({
      source: "rss",
      rank: SOURCE_RANK.rss,
      fields: { name: value, "@type": "Article" },
      provenance: ["rss", "channel"],
    });
  }
  return out;
}

function contentRoot(doc: DocumentModel): ElementNode {
  for (const element of allElements(doc.root)) {
    if (element.tag === "main" || element.tag === "article") return element;
  }
  const bodies = findAll(doc.root, "body");
  return bodies[0] ?? doc.root;
}

function excerptCandidate(doc: DocumentModel): Candidate {
  const scope = contentRoot(doc);
  const heading = findAll(scope, "h1")[0] ?? findAll(scope, "h2")[0];
  const paragraph = findAll(scope, "p")[0];
  const name = heading ? cleanText(textContent(heading)) : "";
  const description = paragraph ? cleanText(textContent(paragraph)) : "";
  const fields: JsonObject = { "@type": "Page" };
  if (name) fields.name = name;
  if (description) fields.description = description;
  return {
    source: "excerpt",
    rank: SOURCE_RANK.excerpt,
    fields,
    provenance: ["excerpt", scope.tag === "#document" ? "body" : scope.tag],
  };
}

function resolveTitle(doc: DocumentModel, fields: JsonObject, source: ExtractionSource): string {
  if (source === "rss") {
    const name = nameOf(fields);
    if (name) return name;
  }
  const titleElement = findAll(doc.root, "title")[0];
  if (titleElement) {
    const value = cleanText(textContent(titleElement));
    if (value) return value;
  }
  const name = nameOf(fields);
  if (name) return name;
  const heading = findAll(doc.root, "h1")[0];
  return heading ? cleanText(textContent(heading)) : "";
}

/**
 * Try structured sources in documented priority order. The earliest source
 * wins; when another source reports a different `name`, the disagreement is
 * recorded in provenance rather than silently merged (fail closed on ambiguity).
 */
export function extractChain(input: ExtractChainInput): ExtractionResult {
  const doc = parseHtml(input.html, input.url);
  const candidates: Candidate[] = [
    ...jsonLdCandidates(doc),
    ...microdataCandidates(doc),
    ...rdfaCandidates(doc),
    ...embeddedCandidates(doc),
    ...rssCandidates(doc),
    excerptCandidate(doc),
  ];
  candidates.sort((left, right) => left.rank - right.rank);

  const winner = candidates[0] ?? {
    source: "excerpt" as ExtractionSource,
    rank: SOURCE_RANK.excerpt,
    fields: {} as JsonObject,
    provenance: ["excerpt", "empty"],
  };
  const winnerName = nameOf(winner.fields);
  const provenance = [...winner.provenance];
  for (const candidate of candidates) {
    if (candidate === winner) continue;
    const otherName = nameOf(candidate.fields);
    if (winnerName && otherName && otherName !== winnerName) {
      provenance.push(`conflict:${candidate.source}:${otherName}`);
    }
  }

  return {
    fields: winner.fields,
    source: winner.source,
    provenance,
    text: htmlToMarkdown(input.html, { mainContent: true }),
    title: resolveTitle(doc, winner.fields, winner.source),
  };
}

/** Map Kumo's finer-grained sources onto Craw's allowed `extractedBy` values. */
export function toExtractedBy(source: ExtractionSource): ExtractedBy {
  switch (source) {
    case "jsonld":
    case "microdata":
    case "rdfa":
      return "jsonld";
    case "embedded":
      return "embedded";
    case "rss":
      return "rss";
    case "excerpt":
      return "excerpt";
  }
}

/** Build a Craw-compatible PageRecord from the extraction chain. */
export function extractPageRecord(input: ExtractPageRecordInput): PageRecordExtraction {
  const extraction = extractChain(input);
  const schemaErrors = validateSchema(extraction.fields, input.schema);
  const title = extraction.title || nameOf(extraction.fields) || input.url;
  const record: PageRecord = {
    schemaVersion: 1,
    id: pageRecordId(input.url),
    url: input.url,
    title,
    text: extraction.text,
    kind: normalizeKind(extraction.fields["@type"]),
    extractedBy: toExtractedBy(extraction.source),
    terms: "public-page",
    retrievedAt: input.now,
  };
  return { record, extraction, schemaErrors };
}
