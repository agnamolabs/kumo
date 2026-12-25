import { describe, it, expect } from "bun:test";

import { pageRecordId } from "../src/core/hash.ts";
import type { JsonObject } from "../src/core/types.ts";
import {
  extractChain,
  extractPageRecord,
  findAll,
  findWithAdaptiveSelector,
  htmlToMarkdown,
  parseHtml,
  textContent,
  toExtractedBy,
  validateSchema,
} from "../src/extract/index.ts";

const SITE = "tests/fixtures/site";
const ORIGIN = "http://localhost:41737/";

async function fixture(name: string): Promise<string> {
  return Bun.file(`${SITE}/${name}`).text();
}

async function schema(): Promise<JsonObject> {
  return JSON.parse(await fixture("schema.json")) as JsonObject;
}

describe("test.extract.chain", () => {
  it("JSON-LD wins on index.html with a jsonld extractedBy", async () => {
    const html = await fixture("index.html");
    const result = extractChain({ url: ORIGIN, html });
    expect(result.source).toBe("jsonld");
    expect(result.fields.name).toBe("Kumo Test Widget");
    expect(result.provenance[0]).toBe("jsonld");
    expect(toExtractedBy(result.source)).toBe("jsonld");
    expect(result.title).toBe("Kumo Fixture Home");
  });

  it("schema.org microdata yields Ada Lovelace", async () => {
    const html = await fixture("about.html");
    const result = extractChain({ url: `${ORIGIN}about.html`, html });
    expect(result.source).toBe("microdata");
    expect(result.fields.name).toBe("Ada Lovelace");
    expect(toExtractedBy(result.source)).toBe("jsonld");
  });

  it("RDFa yields the headline as the extracted name", async () => {
    const html = await fixture("article.html");
    const result = extractChain({ url: `${ORIGIN}article.html`, html });
    expect(result.source).toBe("rdfa");
    expect(result.fields.name).toBe("Deterministic Extraction Notes");
  });

  it("embedded __NEXT_DATA__ state yields the embedded product", async () => {
    const html = await fixture("nested/page.html");
    const result = extractChain({ url: `${ORIGIN}nested/page.html`, html });
    expect(result.source).toBe("embedded");
    expect(result.fields.name).toBe("Embedded Fixture Product");
    expect(toExtractedBy(result.source)).toBe("embedded");
  });

  it("RSS feed.xml yields the rss source and a Feed Entry title", async () => {
    const html = await fixture("feed.xml");
    const result = extractChain({ url: `${ORIGIN}feed.xml`, html });
    expect(result.source).toBe("rss");
    expect(toExtractedBy(result.source)).toBe("rss");
    expect(result.title).toContain("Feed Entry");
    expect(result.fields.name).toContain("Feed Entry");
  });

  it("DOM heuristic fallback yields excerpt on a tiny custom document", () => {
    const html = "<!doctype html><html><head><title>Tiny</title></head>"
      + "<body><main><h1>Excerpt Fallback Title</h1><p>Some prose.</p></main></body></html>";
    const result = extractChain({ url: `${ORIGIN}tiny.html`, html });
    expect(result.source).toBe("excerpt");
    expect(result.fields.name).toBe("Excerpt Fallback Title");
    expect(toExtractedBy(result.source)).toBe("excerpt");
  });

  it("fails closed on ambiguity: earlier source wins and conflict is recorded", () => {
    const html = "<html><head><title>T</title>"
      + '<script type="application/ld+json">{"@type":"Product","name":"First Name"}</script>'
      + "</head><body><main><h1>Second Name</h1></main></body></html>";
    const result = extractChain({ url: `${ORIGIN}ambiguous.html`, html });
    expect(result.source).toBe("jsonld");
    expect(result.fields.name).toBe("First Name");
    expect(result.provenance.some((entry) => entry === "conflict:excerpt:Second Name")).toBe(true);
  });

  it("tokenizes void tags, comments and entities without a dependency", () => {
    const html = '<!doctype html><html><body><!-- c --><p>A &amp; B<img src="x.png"></p></body></html>';
    const doc = parseHtml(html, ORIGIN);
    const paragraph = findAll(doc.root, "p")[0];
    expect(textContent(paragraph)).toContain("A & B");
    expect(findAll(doc.root, "img")).toHaveLength(1);
  });

  it("extractPageRecord is deterministic and satisfies PageRecord rules", async () => {
    const html = await fixture("index.html");
    const fieldsSchema = await schema();
    const input = { url: ORIGIN, html, now: "2020-01-01T00:00:00.000Z", schema: fieldsSchema };
    const first = extractPageRecord(input);
    const second = extractPageRecord(input);

    expect(JSON.stringify(first.record)).toBe(JSON.stringify(second.record));
    expect(first.record.id).toBe(second.record.id);
    expect(first.record.id).toBe(pageRecordId(ORIGIN));
    expect(first.schemaErrors).toEqual([]);
    expect(first.record.schemaVersion).toBe(1);
    expect(first.record.terms).toBe("public-page");
    expect(first.record.retrievedAt).toBe("2020-01-01T00:00:00.000Z");
    expect(first.record.extractedBy).toBe("jsonld");
    expect(first.record.kind).toBe("Product");
    expect(first.record.url).toBe(ORIGIN);
    expect(first.record.title.length).toBeGreaterThan(0);
    expect(first.record.text.length).toBeGreaterThan(0);
  });
});

describe("test.extract.schema", () => {
  it("returns no errors for valid fields", async () => {
    const fieldsSchema = await schema();
    const valid: JsonObject = {
      name: "Kumo Test Widget",
      sku: "KUMO-1",
      price: "19.99",
      description: "A deterministic widget.",
    };
    expect(validateSchema(valid, fieldsSchema)).toEqual([]);
  });

  it("reports sorted missing and wrong-typed fields without a model call", async () => {
    const fieldsSchema = await schema();
    const invalid = JSON.parse('{"name":42,"sku":"KUMO-1"}') as JsonObject;
    expect(validateSchema(invalid, fieldsSchema)).toEqual([
      "field name expected string",
      "missing required field: price",
    ]);
  });

  it("returns no errors when no schema is supplied", () => {
    expect(validateSchema({ name: "anything" })).toEqual([]);
  });
});

describe("test.extract.markdown", () => {
  it("preserves structure and strips header/footer boilerplate", async () => {
    const html = await fixture("index.html");
    const markdown = htmlToMarkdown(html);
    expect(markdown).toContain("# Kumo Test Widget");
    expect(markdown).toContain("- SKU: KUMO-1");
    expect(markdown).toContain("| Name | Kumo Test Widget |");
    expect(markdown).toContain("```");
    expect(markdown).toContain('const kumo = "fixture";');
    expect(markdown).toContain("[about](/about.html)");
    expect(markdown).toContain("![Kumo Test Widget](/widget.png)");
    expect(markdown).not.toContain("Site header boilerplate");
    expect(markdown).not.toContain("Site footer boilerplate");
  });
});

describe("test.extract.adaptive", () => {
  it("chooses by text similarity deterministically", () => {
    const html = '<html><body><div id="first">Alpha target</div>'
      + '<div id="second">Beta target</div></body></html>';
    const doc = parseHtml(html, ORIGIN);
    const candidates = [{ selector: "#second" }, { selector: "#first" }];
    const first = findWithAdaptiveSelector(doc, candidates, { text: "Alpha target" });
    const second = findWithAdaptiveSelector(doc, candidates, { text: "Alpha target" });

    expect(first).toEqual(second);
    expect(first?.selector).toBe("#first");
    expect(first?.value).toBe("Alpha target");
    expect(first?.score ?? 0).toBeGreaterThan(0);
  });

  it("supports tag[attr=value] selectors with attribute and text hints", () => {
    const html = '<html><body><div class="card" data-kind="note">Note body</div>'
      + '<div class="card" data-kind="warn">Warn body</div></body></html>';
    const doc = parseHtml(html, ORIGIN);
    const match = findWithAdaptiveSelector(
      doc,
      [{ selector: ".card[data-kind=warn]" }],
      { text: "Warn body", attribute: { name: "data-kind", value: "warn" } },
    );
    expect(match?.selector).toBe(".card[data-kind=warn]");
    expect(match?.value).toBe("Warn body");
  });

  it("returns null when no candidate matches", () => {
    const doc = parseHtml("<html><body><p>Only text</p></body></html>", ORIGIN);
    expect(findWithAdaptiveSelector(doc, [{ selector: "#missing" }])).toBeNull();
  });
});
