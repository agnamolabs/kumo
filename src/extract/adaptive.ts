/**
 * Deterministic adaptive selector fallback.
 *
 * Reimplements the idea documented for Scrapling's Smart Element Tracking
 * (D4Vinci/Scrapling, BSD-3-Clause -- behavior only, no code copied): keep
 * multiple selector candidates and relocate by text, attribute and DOM-position
 * similarity. No external CSS/XPath engine is used.
 */

import {
  textContent,
  type DocumentModel,
  type ElementNode,
  type HtmlNode,
} from "./html.ts";

export interface SelectorCandidate {
  selector: string;
  weight?: number;
}

export interface AdaptiveHints {
  text?: string;
  attribute?: { name: string; value: string };
  position?: number;
}

export interface AdaptiveMatch {
  value: string;
  selector: string;
  score: number;
}

interface ParsedSelector {
  tag: string | null;
  id: string | null;
  classes: string[];
  attrs: Array<{ name: string; value: string | null }>;
}

function parseSelector(input: string): ParsedSelector {
  let rest = input.trim();
  const parsed: ParsedSelector = { tag: null, id: null, classes: [], attrs: [] };

  const tagMatch = /^[A-Za-z][\w-]*/.exec(rest);
  if (tagMatch) {
    parsed.tag = tagMatch[0].toLowerCase();
    rest = rest.slice(tagMatch[0].length);
  }

  while (rest.length > 0) {
    if (rest[0] === "#") {
      const match = /^#([\w-]+)/.exec(rest);
      if (!match) break;
      parsed.id = match[1];
      rest = rest.slice(match[0].length);
      continue;
    }
    if (rest[0] === ".") {
      const match = /^\.([\w-]+)/.exec(rest);
      if (!match) break;
      parsed.classes.push(match[1]);
      rest = rest.slice(match[0].length);
      continue;
    }
    if (rest[0] === "[") {
      const end = rest.indexOf("]");
      if (end === -1) break;
      const body = rest.slice(1, end).trim();
      const equals = body.indexOf("=");
      if (equals === -1) {
        parsed.attrs.push({ name: body.toLowerCase(), value: null });
      } else {
        const name = body.slice(0, equals).trim().toLowerCase();
        let value = body.slice(equals + 1).trim();
        if (
          value.length >= 2 &&
          ((value[0] === '"' && value[value.length - 1] === '"') ||
            (value[0] === "'" && value[value.length - 1] === "'"))
        ) {
          value = value.slice(1, -1);
        }
        parsed.attrs.push({ name, value });
      }
      rest = rest.slice(end + 1);
      continue;
    }
    break;
  }

  return parsed;
}

function matchesSelector(element: ElementNode, selector: ParsedSelector): boolean {
  if (selector.tag !== null && element.tag !== selector.tag) return false;
  if (selector.id !== null && (element.attrs.id ?? "") !== selector.id) return false;
  if (selector.classes.length > 0) {
    const classes = new Set((element.attrs.class ?? "").split(/\s+/).filter(Boolean));
    for (const className of selector.classes) {
      if (!classes.has(className)) return false;
    }
  }
  for (const constraint of selector.attrs) {
    if (!(constraint.name in element.attrs)) return false;
    if (constraint.value !== null && element.attrs[constraint.name] !== constraint.value) return false;
  }
  return true;
}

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

function normalize(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

function textSimilarity(actual: string, expected: string): number {
  const left = normalize(actual);
  const right = normalize(expected);
  if (!left && !right) return 1;
  if (!left || !right) return 0;
  if (left === right) return 1;

  const leftTokens = new Set(left.split(" "));
  const rightTokens = new Set(right.split(" "));
  let shared = 0;
  for (const token of leftTokens) {
    if (rightTokens.has(token)) shared += 1;
  }
  const union = new Set([...leftTokens, ...rightTokens]).size;
  let score = union > 0 ? shared / union : 0;
  if (left.includes(right) || right.includes(left)) score = Math.max(score, 0.6);
  return score;
}

/**
 * Pick the best element across deterministic selector candidates. Ties are
 * resolved by candidate order, then document order, by only replacing the
 * current best on a strictly greater score.
 */
export function findWithAdaptiveSelector(
  doc: DocumentModel,
  candidates: readonly SelectorCandidate[],
  hints: AdaptiveHints = {},
): AdaptiveMatch | null {
  if (candidates.length === 0) return null;

  const elements = allElements(doc.root);
  const positions = new Map<ElementNode, number>();
  elements.forEach((element, index) => positions.set(element, index));

  let best: AdaptiveMatch | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;

  for (const candidate of candidates) {
    const selector = parseSelector(candidate.selector);
    for (const element of elements) {
      if (!matchesSelector(element, selector)) continue;

      let total = 0;
      let components = 0;
      if (hints.text !== undefined) {
        total += textSimilarity(textContent(element), hints.text);
        components += 1;
      }
      if (hints.attribute) {
        const actual = element.attrs[hints.attribute.name.toLowerCase()];
        total += actual === undefined ? 0 : actual === hints.attribute.value ? 1 : 0.5;
        components += 1;
      }
      if (hints.position !== undefined) {
        const position = positions.get(element) ?? 0;
        total += 1 / (1 + Math.abs(position - hints.position));
        components += 1;
      }

      let score = components > 0 ? total / components : 1;
      score += candidate.weight ?? 0;
      if (score <= bestScore) continue;

      bestScore = score;
      const textValue = textContent(element).replace(/\s+/g, " ").trim();
      const attributeValue = hints.attribute
        ? element.attrs[hints.attribute.name.toLowerCase()] ?? ""
        : "";
      best = {
        value: textValue || attributeValue,
        selector: candidate.selector,
        score,
      };
    }
  }

  return best;
}
