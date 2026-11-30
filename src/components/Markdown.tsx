import { createElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { FRONT_MATTER_WORDS, htmlAsText, markdownHref, shiftedHeading, splitFrontMatter } from "../lib/markdown";

/**
 * Markdown shown as formatted text. It becomes React elements, never HTML: HTML written in it is
 * shown as the text it is, links open only http(s) and mailto (in a new tab, without telling the
 * other site where they came from), any other link is its words, and no picture is loaded (an
 * image is its words and address). Headings start at `base`, below the page's own levels.
 * Loaded only where a skill is shown (see SkillText).
 */
export default function Markdown({ text, base = 4, frontMatter = true }: { text: string; base?: number; frontMatter?: boolean }) {
  const { meta, body } = frontMatter ? splitFrontMatter(text) : { meta: [], body: text };
  const heading = (depth: number) => ({ children }: { children?: ReactNode }) => createElement(`h${shiftedHeading(depth, base)}`, { className: `md-h md-h${depth}` }, children);
  const components: Components = {
    h1: heading(1), h2: heading(2), h3: heading(3), h4: heading(4), h5: heading(5), h6: heading(6),
    a: ({ href, children }) => {
      const to = markdownHref(href);
      return to ? <a href={to} target="_blank" rel="noopener noreferrer">{children}</a> : <span className="md-link-words">{children}</span>;
    },
    img: ({ alt, src }) => <span className="md-image">{alt ? `${alt} ` : ""}({typeof src === "string" ? src : ""})</span>,
    table: ({ children }) => <div className="md-table"><table>{children}</table></div>,
  };
  return (
    <div className="markdown">
      {meta.length > 0 && (
        <aside className="md-front" aria-label="What the assistant reads first">
          <p className="md-front-title">What the assistant reads first<span className="md-front-why">: it decides from this alone whether the skill fits the work</span></p>
          <dl>{meta.map((m) => <div key={m.key}><dt>{FRONT_MATTER_WORDS[m.key] ?? m.key}</dt><dd>{m.value}</dd></div>)}</dl>
        </aside>
      )}
      <ReactMarkdown remarkPlugins={[remarkGfm, htmlAsText]} components={components} skipHtml={false} urlTransform={(u) => u}>{body}</ReactMarkdown>
    </div>
  );
}
