// A skill is a Markdown file. What of it is read before the text (the front matter) and the rules
// that keep Markdown safe to show: it becomes React elements, never HTML (src/components/Markdown.tsx).

import { validHref } from "./richText";

/** One line of the front matter: `name: process-request-gcp-project`. */
export interface FrontMatterLine { key: string; value: string }

/**
 * The front matter of a skill (the lines between an opening "---" and the next "---") and the text
 * after it. Each line is `key: value`; a quoted value is unquoted the way the generator quotes it
 * (`\"` and `\\`). A file without front matter is all text.
 */
export function splitFrontMatter(text: string): { meta: FrontMatterLine[]; body: string } {
  const m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!m) return { meta: [], body: text };
  const meta: FrontMatterLine[] = [];
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*):[ \t]*(.*)$/.exec(line);
    if (!kv) continue;
    let value = kv[2].trim();
    if (/^".*"$/.test(value)) value = value.slice(1, -1).replace(/\\(["\\])/g, "$1");
    else if (/^'.*'$/.test(value)) value = value.slice(1, -1).replace(/''/g, "'");
    meta.push({ key: kv[1], value });
  }
  return { meta, body: text.slice(m[0].length).replace(/^(?:[ \t]*\r?\n)+/, "") };
}

/** What a key of the front matter means, in words; a key the generator adds later is shown as it is. */
export const FRONT_MATTER_WORDS: Record<string, string> = {
  name: "Name",
  description: "When to use it",
  tools: "Tools it may use",
};

/** A link a skill may open: http(s) and mailto only, by the one link rule; anything else is its words. */
export const markdownHref = (href: unknown): string | null => (typeof href === "string" && validHref(href) ? href : null);

/** The heading level a Markdown heading is shown at: `base` for "#", one lower for each more "#", never past h6. */
export const shiftedHeading = (depth: number, base: number): 1 | 2 | 3 | 4 | 5 | 6 => Math.min(6, Math.max(1, base + depth - 1)) as 1 | 2 | 3 | 4 | 5 | 6;

/**
 * The level of the highest heading of a Markdown text (1 for "#" or a line of = under a line, 2 for
 * "##" or a line of - under one), outside its code; 0 when it has none.
 */
export function topHeading(text: string): number {
  let top = 0, fence = "";
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  lines.forEach((line, i) => {
    const t = line.replace(/^ {0,3}/, "");
    if (fence) { if (t.startsWith(fence) && t.replace(new RegExp(`[${fence[0]}\\s]`, "g"), "") === "") fence = ""; return; }
    const f = /^(`{3,}|~{3,})/.exec(t);
    if (f) { fence = f[1]; return; }
    const atx = /^(#{1,6})(\s|$)/.exec(t);
    let level = atx ? atx[1].length : 0;
    if (!level && i > 0 && lines[i - 1].trim() && /^(=+|-+)\s*$/.test(t) && !/^\s{0,3}([-+*>#]|\d+[.)]|`{3}|~{3})/.test(lines[i - 1])) level = t[0] === "=" ? 1 : 2;
    if (level && (!top || level < top)) top = level;
  });
  return top;
}

/**
 * The `base` that shows extra guidance under the heading of its section (`sectionLevel`, h3 on the
 * Skills tab): its highest heading one level under it, the others following, as the generator puts
 * them in the file under "## Extra guidance" (`guidance` in server/internal/skills/text.go).
 */
export const guidanceBase = (text: string, sectionLevel: number): number => sectionLevel + 2 - (topHeading(text) || 1);

interface MdNode { type: string; value?: string; children?: MdNode[] }

/**
 * A remark plugin: HTML written in the Markdown is shown as the text it is. Block HTML becomes a
 * paragraph of that text, inline HTML a piece of text; nothing of it is ever parsed as HTML.
 */
export function htmlAsText() {
  const walk = (node: MdNode, inBlock: boolean) => {
    if (!node.children) return;
    node.children = node.children.map((c) => {
      if (c.type !== "html") { walk(c, c.type === "root" || c.type === "blockquote" || c.type === "listItem"); return c; }
      const text: MdNode = { type: "text", value: c.value ?? "" };
      return inBlock ? { type: "paragraph", children: [text] } : text;
    });
  };
  return (tree: MdNode) => { walk(tree, true); };
}
