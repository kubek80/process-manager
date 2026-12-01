import { createElement, useEffect, useRef, useState, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { ExternalLink } from "lucide-react";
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
      return to ? <a className="leaves" href={to} target="_blank" rel="noopener noreferrer">{children}<ExternalLink className="leave-mark" size={12} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a> : <span className="md-link-words">{children}</span>;
    },
    img: ({ alt, src }) => <span className="md-image">{alt ? `${alt} ` : ""}({typeof src === "string" ? src : ""})</span>,
    table: ({ children }) => <TableFrame>{children}</TableFrame>,
    pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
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

/**
 * A code block of a formatted skill. On a phone it wraps (as Source does); wider, a block longer
 * than its box scrolls inside itself: then, and only then, it takes the keyboard (with a name), and a
 * faded edge shows on the side that has more. What it measures is set from the browser's own
 * size and scroll events, never in answer to its own drawing.
 */
/**
 * What a code block is, from the line or heading just before it ("Good:" gives "Good example, "):
 * a block that scrolls takes the keyboard, and its name must tell it from the others. A group, not
 * a landmark: a skill has many.
 */
function context(pre: HTMLElement | null): string {
  const before = pre?.parentElement?.previousElementSibling?.textContent?.replace(/\s+/g, " ").trim().replace(/:$/, "") ?? "";
  if (!before || before.length > 60) return "";
  return /^(good|bad)$/i.test(before) ? `${before} example, ` : `${before}, `;
}

/** Which sides of a box that may scroll sideways have more behind them, from the browser's own size and scroll events. */
function useMore(ref: React.RefObject<HTMLElement | null>) {
  const [more, setMore] = useState({ left: false, right: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => {
      const left = el.scrollLeft > 1, right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
    };
    check();
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(check);
    watch?.observe(el);
    el.addEventListener("scroll", check, { passive: true });
    return () => { watch?.disconnect(); el.removeEventListener("scroll", check); };
  }, [ref]);
  // the fade is drawn by the frame over the box's edge, never as a mask on the box: a mask would
  // cut away the focus ring of the box, which takes the keyboard exactly when it scrolls
  const fade = [more.left ? "start" : "", more.right ? "end" : ""].filter(Boolean).join(" ");
  return { scrolls: more.left || more.right, fade: fade || undefined };
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const ref = useRef<HTMLPreElement>(null);
  const { scrolls, fade } = useMore(ref);
  return (
    <div className="fade-frame md-code-frame" data-fade={fade}>
      <pre ref={ref} className="md-code" {...(scrolls ? { tabIndex: 0, role: "group", "aria-label": `${context(ref.current)}code, scrolls sideways` } : {})}>{children}</pre>
    </div>
  );
}

/**
 * A table of a skill: its words stay whole, and a table wider than its box scrolls sideways inside
 * its own frame (as a code block does: then, and only then, it takes the keyboard, with a name).
 */
function TableFrame({ children }: { children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const { scrolls, fade } = useMore(ref);
  return (
    <div className="fade-frame md-table-frame" data-fade={fade}>
      <div ref={ref} className="md-table" {...(scrolls ? { tabIndex: 0, role: "group", "aria-label": "Table, scrolls sideways" } : {})}><table>{children}</table></div>
    </div>
  );
}
