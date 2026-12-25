/** Public API for the standalone, zero-dependency Kumo extraction module. */

export type { ElementNode, TextNode, HtmlNode, DocumentModel } from "./html.ts";
export { parseHtml, textContent, findAll, attr } from "./html.ts";

export type { ExtractionSource, ExtractionResult } from "./chain.ts";
export { extractChain, toExtractedBy, extractPageRecord } from "./chain.ts";

export { validateSchema } from "./schema.ts";
export { htmlToMarkdown } from "./markdown.ts";

export type { SelectorCandidate } from "./adaptive.ts";
export { findWithAdaptiveSelector } from "./adaptive.ts";
