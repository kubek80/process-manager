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
