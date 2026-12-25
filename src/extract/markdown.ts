/**
 * Deterministic HTML -> Markdown conversion.
 *
 * Reimplements documented behavior only: Firecrawl's `onlyMainContent`
 * deterministic filter (firecrawl/firecrawl, AGPL-3.0 -- behavior, never code)
 * and Scrapling's clean `page.markdown()` idea (D4Vinci/Scrapling, BSD-3-Clause
 * -- behavior, never code). No model calls, clock reads, or random values.
 */

import {
  findAll,
  parseHtml,
  textContent,
  type ElementNode,
  type HtmlNode,
} from "./html.ts";

export interface MarkdownOptions {
  mainContent?: boolean;
}

const SKIP_TAGS = new Set([
  "script", "style", "noscript", "template", "svg", "canvas",
  "header", "footer", "nav", "aside", "head", "form", "button",
]);

const INLINE_TAGS = new Set([
  "a", "img", "code", "strong", "b", "em", "i", "small", "span", "time",
  "br", "del", "s", "u", "sub", "sup", "label", "abbr", "cite", "q",
  "mark", "wbr", "input", "select", "textarea", "kbd", "var",
]);

const HEADING = /^h[1-6]$/;

function collapse(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function selectContentRoot(root: ElementNode): ElementNode {
  let found: ElementNode | null = null;
  const visit = (node: HtmlNode): void => {
    if (found !== null || node.type !== "element") return;
    if (node.tag === "main" || node.tag === "article") {
      found = node;
      return;
    }
    for (const child of node.children) visit(child);
  };
  visit(root);
  if (found !== null) return found;
  const bodies = findAll(root, "body");
  return bodies[0] ?? root;
}

function inline(node: HtmlNode): string {
  if (node.type === "text") return node.text.replace(/\s+/g, " ");
  if (SKIP_TAGS.has(node.tag)) return "";

  const inner = node.children.map(inline).join("");
  switch (node.tag) {
    case "a": {
      const href = node.attrs.href ?? "";
      const label = collapse(inner);
      return href ? `[${label}](${href})` : label;
    }
    case "img": {
      const src = node.attrs.src ?? "";
      const alt = collapse(node.attrs.alt ?? "");
      return src ? `![${alt}](${src})` : alt;
    }
    case "code": {
      const value = collapse(inner);
      return value ? "`" + value + "`" : "";
    }
    case "strong":
    case "b": {
      const value = collapse(inner);
      return value ? `**${value}**` : "";
    }
    case "em":
    case "i": {
      const value = collapse(inner);
      return value ? `*${value}*` : "";
    }
    case "del":
    case "s": {
      const value = collapse(inner);
      return value ? `~~${value}~~` : "";
    }
    case "br":
      return " ";
    default:
      return inner;
  }
}

function renderList(list: ElementNode, ordered: boolean): string {
  const lines: string[] = [];
  let index = 1;
  for (const child of list.children) {
    if (child.type !== "element" || child.tag !== "li") continue;
    const parts: string[] = [];
    let buffer = "";
    for (const item of child.children) {
      if (item.type === "element" && (item.tag === "ul" || item.tag === "ol")) {
        const text = collapse(buffer);
        if (text) parts.push(text);
        buffer = "";
        const nested = renderList(item, item.tag === "ol")
          .split("\n")
          .map((line) => `  ${line}`)
          .join("\n");
        if (nested) parts.push(nested);
        continue;
      }
      if (item.type === "element" && !INLINE_TAGS.has(item.tag) && item.tag !== "p") {
        const text = collapse(buffer);
        if (text) parts.push(text);
        buffer = "";
        const nested = block(item);
        if (nested) parts.push(nested);
        continue;
      }
      buffer += inline(item);
    }
    const text = collapse(buffer);
    if (text) parts.push(text);
    const marker = ordered ? `${index}.` : "-";
    lines.push(`${marker} ${parts.join(" ").trim()}`);
  }
  return lines.join("\n");
}

function renderTable(table: ElementNode): string {
  const rows = findAll(table, "tr");
  if (!rows.length) return "";
  const matrix = rows.map((row) => {
    const cells = row.children.filter(
      (cell): cell is ElementNode =>
        cell.type === "element" && (cell.tag === "td" || cell.tag === "th"),
    );
    return cells.map((cell) => collapse(cell.children.map(inline).join("")));
  });
  const width = matrix.reduce((max, row) => Math.max(max, row.length), 1);
  const normalized = matrix.map((row) => {
    const padded = row.slice();
    while (padded.length < width) padded.push("");
    return padded;
  });
  const header = normalized[0] ?? [];
  const lines = [
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
  ];
  for (const row of normalized.slice(1)) lines.push(`| ${row.join(" | ")} |`);
  return lines.join("\n");
}

function block(node: ElementNode): string {
  if (SKIP_TAGS.has(node.tag)) return "";
  if (HEADING.test(node.tag)) {
    const level = Number(node.tag[1]);
    const text = collapse(node.children.map(inline).join(""));
    return text ? `${"#".repeat(level)} ${text}` : "";
  }
  switch (node.tag) {
    case "p":
      return collapse(node.children.map(inline).join(""));
    case "pre": {
      const raw = textContent(node)
        .replace(/\r\n/g, "\n")
        .replace(/^\n+/, "")
        .replace(/\n+$/, "");
      return raw.trim() ? "```\n" + raw + "\n```" : "";
    }
    case "ul":
      return renderList(node, false);
    case "ol":
      return renderList(node, true);
    case "table":
      return renderTable(node);
    case "blockquote": {
      const content = renderChildren(node.children);
      if (!content) return "";
      return content.split("\n").map((line) => `> ${line}`).join("\n");
    }
    case "hr":
      return "---";
    default:
      return renderChildren(node.children);
  }
}

function renderChildren(children: readonly HtmlNode[]): string {
  const blocks: string[] = [];
  let buffer = "";
  const flush = (): void => {
    const text = collapse(buffer);
    if (text) blocks.push(text);
    buffer = "";
  };

  for (const child of children) {
    if (child.type === "text") {
      buffer += inline(child);
      continue;
    }
    if (SKIP_TAGS.has(child.tag)) continue;
    if (!INLINE_TAGS.has(child.tag)) {
      flush();
      const rendered = block(child);
      if (rendered) blocks.push(rendered);
      continue;
    }
    buffer += inline(child);
  }
  flush();
  return blocks.join("\n\n");
}

/**
 * Convert HTML to clean Markdown. Main content is selected by default: the
 * first `main` or `article` subtree (falling back to `body`), with header,
 * footer, nav and script boilerplate removed.
 */
export function htmlToMarkdown(html: string, options: MarkdownOptions = {}): string {
  const document = parseHtml(html, "");
  const mainContent = options.mainContent !== false;
  const scope = mainContent ? selectContentRoot(document.root) : document.root;
  return renderChildren(scope.children).replace(/\n{3,}/g, "\n\n").trim();
}
