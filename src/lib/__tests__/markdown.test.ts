import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "../../components/Markdown";
import { markdownHref, shiftedHeading, splitFrontMatter } from "../markdown";

// A skill is shown as formatted text. Its extra guidance is typed by people, so the Markdown is
// treated as hostile: it becomes React elements, never HTML, and nothing is loaded from elsewhere.

const html = (text: string, base?: number) => renderToStaticMarkup(createElement(Markdown, { text, base }));

describe("the front matter", () => {
  it("is read into its lines, quoted values unquoted the way the generator quotes them", () => {
    const { meta, body } = splitFrontMatter('---\nname: process-x\ndescription: "Follow “X”: a \\"quoted\\" word and a \\\\ backslash"\ntools: Read, Grep\n---\n\n# Pattern: X\n');
    expect(meta).toEqual([
      { key: "name", value: "process-x" },
      { key: "description", value: 'Follow “X”: a "quoted" word and a \\ backslash' },
      { key: "tools", value: "Read, Grep" },
    ]);
    expect(body).toBe("# Pattern: X\n");
  });
  it("is nothing when the file has none, and the whole text stays", () => {
    expect(splitFrontMatter("# Title\n\ntext")).toEqual({ meta: [], body: "# Title\n\ntext" });
    expect(splitFrontMatter("---\nnot closed\n# Title")).toEqual({ meta: [], body: "---\nnot closed\n# Title" });
  });
  it("is shown as a quiet block above the text, in words, not as code or a heading", () => {
    const out = html('---\nname: standard-x\ndescription: "Apply the standard"\n---\n\n# Standard: X\n');
    expect(out).toContain('<aside class="md-front" aria-label="What the assistant reads first">');
    expect(out).toContain("<dt>Name</dt><dd>standard-x</dd>");
    expect(out).toContain("<dt>When to use it</dt><dd>Apply the standard</dd>");
    expect(out).not.toMatch(/<hr|<pre|<code>name/);
  });
});

describe("the text", () => {
  it("formats what skills use: headings below the page's levels, lists, bold, italic, code, quotes, tables, rules", () => {
    const out = html("# Title\n\n## Steps\n\n1. **You** - *do it*\n   - `code`\n2. Next\n\n> a quote\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n---\n\n```\nblock\n```\n");
    expect(out).toContain('<h4 class="md-h md-h1">Title</h4>');
    expect(out).toContain('<h5 class="md-h md-h2">Steps</h5>');
    expect(out).toMatch(/<ol>\s*<li><strong>You<\/strong> - <em>do it<\/em>\s*<ul>\s*<li><code>code<\/code><\/li>/);
    expect(out).toContain("<blockquote>");
    expect(out).toContain('<div class="md-table"><table>');
    expect(out).toContain("<hr/>");
    expect(out).toContain(`<pre class="md-code"><code>block\n</code></pre>`);
  });
  it("never goes past h6", () => {
    expect(shiftedHeading(6, 4)).toBe(6);
    expect(html("#### Deep", 4)).toContain("<h6");
  });
});

describe("hostile Markdown", () => {
  it("shows HTML as the text it is: no script, no element with a handler", () => {
    const out = html('<script>alert(1)</script>\n\nText <img src=x onerror="alert(1)"> more\n\n<div style="color:red">block</div>\n');
    expect(out).not.toMatch(/<script|<img|<div style/);
    expect(out).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(out).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(out).toContain("&lt;div style=&quot;color:red&quot;&gt;block&lt;/div&gt;");
  });
  it("opens only http(s) and mailto links, in a new tab without a referrer; any other link is its words", () => {
    const out = html("[a](javascript:alert(1)) [b](data:text/html,<b>x</b>) [c](vbscript:x) [d](https://example.com/x \"A title\") [e](mailto:team@example.com) [f](/relative) [g](JAVASCRIPT:alert(1))");
    expect(out).not.toMatch(/javascript:|data:|vbscript:|href="\/relative"/i);
    // with the visible mark for leaving the portal (aria-hidden) and the words for a screen reader
    const mark = /<svg[^>]*class="[^"]*leave-mark"[^>]*aria-hidden="true">.*?<\/svg>/.source;
    expect(out).toMatch(new RegExp(`<a class="leaves" href="https://example\\.com/x" target="_blank" rel="noopener noreferrer">d${mark}<span class="sr-only"> \\(opens in a new tab\\)</span></a>`));
    expect(out).toMatch(new RegExp(`<a class="leaves" href="mailto:team@example\\.com" target="_blank" rel="noopener noreferrer">e${mark}<span class="sr-only"> \\(opens in a new tab\\)</span></a>`));
    for (const w of ["a", "b", "c", "f", "g"]) expect(out).toContain(`<span class="md-link-words">${w}</span>`);
    expect(markdownHref("https://ex ample.com")).toBeNull();
  });
  it("loads no picture: an image is its words and its address", () => {
    const out = html("![a diagram](https://other.example/a.png) and ![](data:image/png;base64,AAAA)");
    expect(out).not.toMatch(/<img/);
    expect(out).toContain('<span class="md-image">a diagram (https://other.example/a.png)</span>');
  });
  it("holds up against long lines, deep lists, a pipe in a table cell and an unclosed code fence", () => {
    const long = "x".repeat(20000);
    expect(html(long)).toContain(long);
    const deep = Array.from({ length: 60 }, (_, i) => `${"  ".repeat(i)}- level ${i}`).join("\n");
    expect(html(deep)).toContain("level 59");
    const table = html("| A | B |\n| - | - |\n| a \\| b | c |\n");
    expect(table).toContain("<td>a | b</td>");
    const fence = html("```\n<script>alert(1)</script>\nnever closed");
    expect(fence).toContain(`<pre class="md-code"><code>&lt;script&gt;alert(1)&lt;/script&gt;\nnever closed`);
    expect(fence).not.toContain("<script");
  });
  it("keeps HTML in code as text too", () => {
    expect(html("`<b>x</b>`")).toContain("<code>&lt;b&gt;x&lt;/b&gt;</code>");
  });
});

// The generator's own text (server/internal/skills/testdata, written and checked by its Go tests)
// rendered by the app: with twelve steps, each step's description and actions stay inside its item,
// from step 10 on as well; twelve requirements are twelve headings with their lists under them.
describe("a long skill as the app shows it", () => {
  const golden = (name: string) => readFileSync(new URL(`../../../server/internal/skills/testdata/${name}`, import.meta.url), "utf8");
  it("keeps the lines of steps 10 to 12 inside their step", () => {
    const out = html(golden("twelve-steps.md"));
    expect(out.match(/<ol/g)).toHaveLength(1); // one list of steps, never restarted at 10
    for (let n = 1; n <= 12; n++) {
      const start = out.indexOf(`Step ${n} (action)`);
      const end = n < 12 ? out.indexOf(`Step ${n + 1} (action)`) : out.length;
      const item = out.slice(start, end);
      expect(item).toContain(`<p>What step ${n} is about.</p>`);
      expect(item).toContain(`<li>Do ${n}.</li>`);
      if (n < 12) expect(item).not.toContain("</ol>"); // the list goes on after the step
    }
  });
  it("shows twelve requirements as twelve headings with their lists", () => {
    const out = html(golden("twelve-requirements.md"));
    for (let n = 1; n <= 12; n++) expect(out).toMatch(new RegExp(`<h\\d[^>]*>T-${String(n).padStart(2, "0")} · Rule ${n} · MUST</h\\d>\\s*<p>Rule ${n} holds.</p>`));
    expect(out).toContain("<li>Comply with 10.</li>");
  });
});

describe("extra guidance under its section", () => {
  it("puts its highest heading one level under the section's heading, as the generator does in the file", async () => {
    const { guidanceBase, topHeading } = await import("../markdown");
    expect(topHeading("# Top\n\n###### Six\n\n```\n# not a heading\n```")).toBe(1);
    expect(topHeading("text\n=====\n")).toBe(1);
    expect(topHeading("text\n---\n")).toBe(2);
    expect(topHeading("- item\n---\n")).toBe(0);
    expect(topHeading("No heading at all")).toBe(0);
    // under the h3 of the Skills tab: "# Top" is h4, "###### Six" stays h6 at most
    expect(guidanceBase("# Top\n\n###### Six", 3)).toBe(4);
    expect(html("# Top\n\n## Next", guidanceBase("# Top\n\n## Next", 3))).toContain("<h4 class=\"md-h md-h1\">Top</h4>\n<h5 class=\"md-h md-h2\">Next</h5>");
    // a text whose highest heading is ### is shown the same way: its ### under the section
    expect(html("### Three", guidanceBase("### Three", 3))).toContain('<h4 class="md-h md-h3">Three</h4>');
  });
});
