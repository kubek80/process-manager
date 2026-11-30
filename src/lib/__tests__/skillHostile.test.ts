import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "../../components/Markdown";

// A field's text never makes structure in a skill. The generator's test
// (server/internal/skills/hostile_test.go) writes the skill, the review agent and the walk-through
// of a pattern and a standard whose every plain field holds every value of
// server/internal/skills/testdata/hostile.json at once, and the same with plain words; here both are
// drawn by the app's own Markdown component, and what it draws must have the same blocks.

const dir = "server/internal/skills/testdata/hostile";
const read = (name: string) => readFileSync(`${dir}/${name}.md`, "utf8");
const BLOCKS = ["h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "table", "pre", "blockquote", "hr"];
const count = (text: string) => {
  const html = renderToStaticMarkup(createElement(Markdown, { text, base: 1 }));
  return Object.fromEntries(BLOCKS.map((b) => [b, (html.match(new RegExp(`<${b}[ >]`, "g")) ?? []).length]));
};

describe("a skill whose fields hold Markdown and line breaks", () => {
  for (const kind of ["pattern", "standard", "review"]) {
    it(`has the blocks of the same ${kind} with plain words: headings, lists, tables, code, quotes and rules`, () => {
      expect(count(read(`hostile-${kind}`))).toEqual(count(read(`plain-${kind}`)));
    });
  }
  it("keeps the person's line breaks as line breaks, and the words as typed", () => {
    const html = renderToStaticMarkup(createElement(Markdown, { text: read("hostile-standard"), base: 1 }));
    expect(html).toContain("Line one<br/>");
    expect(html).toContain("# Not a heading<br/>");
    expect(html).toContain("*.go");
  });
});
