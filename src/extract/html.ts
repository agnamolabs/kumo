/**
 * Minimal forgiving HTML/XML tokenizer and tree builder with zero dependencies.
 *
 * Kumo-owned implementation of well-understood DOM tokenization behavior. The
 * model mirrors the browser DOM node model summarized by MDN contributors, and
 * the forgiving (auto-closing) approach follows the behavior described in the
 * Kumo extraction research notes. No third-party parser code is copied.
 */

export interface TextNode {
  type: "text";
  text: string;
}

export interface ElementNode {
  type: "element";
  tag: string;
  attrs: Record<string, string>;
  children: HtmlNode[];
}

export type HtmlNode = ElementNode | TextNode;

export interface DocumentModel {
  root: ElementNode;
  url: string;
}

type Token =
  | { kind: "open"; tag: string; attrs: Record<string, string>; selfClosing: boolean }
  | { kind: "close"; tag: string }
  | { kind: "text"; text: string };

/** HTML void elements never push onto the open-element stack. */
const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta",
  "param", "source", "track", "wbr",
]);

/** Elements whose contents are literal text (raw JSON, CSS, scripts, titles). */
const RAW_TEXT_TAGS = new Set(["script", "style", "textarea", "title"]);

function decodeEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (whole, name: string) => {
    switch (name) {
      case "amp": return "&";
      case "lt": return "<";
      case "gt": return ">";
      case "quot": return '"';
      case "apos": return "'";
      case "nbsp": return " ";
      case "hellip": return "…";
      case "mdash": return "—";
      case "ndash": return "–";
      default: break;
    }
    if (name[0] === "#") {
      const hex = name[1] === "x" || name[1] === "X";
      const code = Number.parseInt(hex ? name.slice(2) : name.slice(1), hex ? 16 : 10);
      if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return whole;
        }
      }
    }
    return whole;
  });
}

interface OpenTag {
  tag: string;
  attrs: Record<string, string>;
  selfClosing: boolean;
  next: number;
}

function parseOpenTag(html: string, start: number): OpenTag {
  const length = html.length;
  let i = start + 1;
  let name = "";
  while (i < length && !/[\s\/>]/.test(html[i] ?? "")) {
    name += html[i];
    i += 1;
  }
  const tag = name.toLowerCase();
  const attrs: Record<string, string> = {};
  let selfClosing = false;

  while (i < length) {
    while (i < length && /\s/.test(html[i] ?? "")) i += 1;
    if (i >= length) break;
    const ch = html[i] ?? "";
    if (ch === ">") {
      i += 1;
      break;
    }
    if (ch === "/") {
      if (html[i + 1] === ">") {
        selfClosing = true;
        i += 2;
        break;
      }
      i += 1;
      continue;
    }

    let attrName = "";
    while (i < length && !/[\s=\/>]/.test(html[i] ?? "")) {
      attrName += html[i];
      i += 1;
    }
    if (!attrName) {
      i += 1;
      continue;
    }
    while (i < length && /\s/.test(html[i] ?? "")) i += 1;
    let value = "";
    if (html[i] === "=") {
      i += 1;
      while (i < length && /\s/.test(html[i] ?? "")) i += 1;
      const quote = html[i];
      if (quote === '"' || quote === "'") {
        i += 1;
        while (i < length && html[i] !== quote) {
          value += html[i];
          i += 1;
        }
        if (i < length) i += 1;
      } else {
        while (i < length && !/[\s>]/.test(html[i] ?? "")) {
          value += html[i];
          i += 1;
        }
      }
    }
    attrs[attrName.toLowerCase()] = decodeEntities(value);
  }

  return { tag, attrs, selfClosing, next: i };
}

function findRawClose(html: string, from: number, tag: string): number {
  const lowered = html.toLowerCase();
  const needle = `</${tag}`;
  let pos = lowered.indexOf(needle, from);
  while (pos !== -1) {
    const after = html[pos + needle.length];
    if (after === undefined || after === ">" || after === "/" || /\s/.test(after)) return pos;
    pos = lowered.indexOf(needle, pos + 1);
  }
  return -1;
}

function tokenize(html: string): Token[] {
  const tokens: Token[] = [];
  const length = html.length;
  let i = 0;
  let rawTag: string | null = null;

  while (i < length) {
    if (rawTag !== null) {
      const close = findRawClose(html, i, rawTag);
      if (close === -1) {
        tokens.push({ kind: "text", text: html.slice(i) });
        i = length;
      } else {
        const raw = html.slice(i, close);
        // Script/style content is pushed verbatim: JSON must not be entity-decoded.
        if (raw) tokens.push({ kind: "text", text: raw });
        i = close;
        rawTag = null;
      }
      continue;
    }

    if (html[i] === "<") {
      if (html.startsWith("<!--", i)) {
        const end = html.indexOf("-->", i + 4);
        i = end === -1 ? length : end + 3;
        continue;
      }
      if (html.startsWith("<![CDATA[", i)) {
        const end = html.indexOf("]]>", i + 9);
        const content = end === -1 ? html.slice(i + 9) : html.slice(i + 9, end);
        if (content) tokens.push({ kind: "text", text: decodeEntities(content) });
        i = end === -1 ? length : end + 3;
        continue;
      }
      if (html.startsWith("<!", i)) {
        const end = html.indexOf(">", i + 2);
        i = end === -1 ? length : end + 1;
        continue;
      }
      if (html.startsWith("<?", i)) {
        const end = html.indexOf("?>", i + 2);
        i = end === -1 ? length : end + 2;
        continue;
      }
      if (html.startsWith("</", i)) {
        const end = html.indexOf(">", i + 2);
        if (end === -1) {
          i = length;
          continue;
        }
        tokens.push({ kind: "close", tag: html.slice(i + 2, end).trim().toLowerCase() });
        i = end + 1;
        continue;
      }

      const parsed = parseOpenTag(html, i);
      i = parsed.next;
      if (!parsed.tag) continue;
      tokens.push({
        kind: "open",
        tag: parsed.tag,
        attrs: parsed.attrs,
        selfClosing: parsed.selfClosing,
      });
      if (!parsed.selfClosing && !VOID_TAGS.has(parsed.tag) && RAW_TEXT_TAGS.has(parsed.tag)) {
        rawTag = parsed.tag;
      }
      continue;
    }

    const next = html.indexOf("<", i);
    const end = next === -1 ? length : next;
    const raw = html.slice(i, end);
    if (raw) tokens.push({ kind: "text", text: decodeEntities(raw) });
    i = end;
  }

  return tokens;
}

/** Parse HTML or XML into a forgiving tree. The root is a synthetic document element. */
export function parseHtml(html: string, url: string): DocumentModel {
  const root: ElementNode = { type: "element", tag: "#document", attrs: {}, children: [] };
  const stack: ElementNode[] = [root];

  for (const token of tokenize(html)) {
    if (token.kind === "open") {
      const node: ElementNode = { type: "element", tag: token.tag, attrs: token.attrs, children: [] };
      stack[stack.length - 1].children.push(node);
      if (!token.selfClosing && !VOID_TAGS.has(token.tag)) stack.push(node);
      continue;
    }
    if (token.kind === "close") {
      for (let idx = stack.length - 1; idx > 0; idx -= 1) {
        if (stack[idx].tag === token.tag) {
          stack.length = idx;
          break;
        }
      }
      continue;
    }
    if (token.text) stack[stack.length - 1].children.push({ type: "text", text: token.text });
  }

  return { root, url };
}

/** Concatenate all text in a subtree in document order. */
export function textContent(node: HtmlNode): string {
  if (node.type === "text") return node.text;
  let out = "";
  for (const child of node.children) out += textContent(child);
  return out;
}

/** Return all elements with the given tag in the subtree rooted at `node`. */
export function findAll(node: HtmlNode, tag: string): ElementNode[] {
  const wanted = tag.toLowerCase();
  const out: ElementNode[] = [];
  const visit = (current: HtmlNode): void => {
    if (current.type !== "element") return;
    if (current.tag === wanted) out.push(current);
    for (const child of current.children) visit(child);
  };
  visit(node);
  return out;
}

/** Case-insensitive attribute access; missing attributes become the empty string. */
export function attr(node: ElementNode, name: string): string {
  return node.attrs[name.toLowerCase()] ?? "";
}
