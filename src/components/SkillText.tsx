import { lazy, Suspense, useState } from "react";
import { Loading } from "./ui";
import { usePrinting } from "../lib/media";

// the Markdown renderer is loaded only where a skill is shown
const Markdown = lazy(() => import("./Markdown"));

export type SkillView = "formatted" | "source";
const VIEW_KEY = "pm:skill-view";

/** A person's own default for how a skill is shown: Formatted unless they chose Source. */
export function rememberedSkillView(): SkillView {
  try { return localStorage.getItem(VIEW_KEY) === "source" ? "source" : "formatted"; } catch { return "formatted"; }
}

/** Markdown as formatted text, loaded on demand (front matter off, e.g. for extra guidance). */
export function MarkdownText({ text, base = 4, frontMatter = false }: { text: string; base?: number; frontMatter?: boolean }) {
  return <Suspense fallback={<Loading />}><Markdown text={text} base={base} frontMatter={frontMatter} /></Suspense>;
}

/**
 * The text of a skill or review agent: Formatted (what opens: the front matter as a quiet block,
 * then the text) or Source (the whole file exactly as downloaded). The choice is the person's own
 * default in this browser, never in the address.
 */
export function SkillText({ text, label, base = 4, tools }: { text: string; label: string; base?: number; tools?: React.ReactNode }) {
  const [view, setView] = useState<SkillView>(rememberedSkillView);
  const printing = usePrinting(); // a skill prints as formatted text, whatever is shown
  const choose = (v: SkillView) => { setView(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* private mode: it lasts for this page */ } };
  return (
    <div className="skill-text">
      <div className="skill-text-bar">
        <div className="seg skill-view" role="group" aria-label="Show the skill">
          {(["formatted", "source"] as const).map((v) => (
            <button key={v} type="button" className={`seg-item ${view === v ? "on" : ""}`} aria-pressed={view === v} onClick={() => choose(v)}>{v === "formatted" ? "Formatted" : "Source"}</button>
          ))}
        </div>
        {tools}
      </div>
      {view === "source" && !printing
        ? <pre className="skill-content" tabIndex={0} aria-label={label}>{text}</pre>
        : <div className="skill-content skill-formatted" tabIndex={0} role="region" aria-label={label}><MarkdownText text={text} base={base} frontMatter /></div>}
    </div>
  );
}
