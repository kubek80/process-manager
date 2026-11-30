import { useState } from "react";
import { Bot, Sparkles } from "lucide-react";
import { usePrinting } from "../lib/media";
import { onDemand } from "./OnDemand";

// the Markdown renderer is loaded only where a skill is shown; when it cannot be, the box says so
// and shows the text as it is, as Source does
const Markdown = onDemand(() => import("./Markdown"), "The formatted text");

export type SkillView = "formatted" | "source";
const VIEW_KEY = "pm:skill-view";

/** A person's own default for how a skill is shown: Formatted unless they chose Source. */
export function rememberedSkillView(): SkillView {
  try { return localStorage.getItem(VIEW_KEY) === "source" ? "source" : "formatted"; } catch { return "formatted"; }
}

/** Markdown as formatted text, loaded on demand (front matter off, e.g. for extra guidance). */
export function MarkdownText({ text, base = 4, frontMatter = false }: { text: string; base?: number; frontMatter?: boolean }) {
  return <Markdown text={text} base={base} frontMatter={frontMatter} failed={<pre className="skill-content skill-as-text">{text}</pre>} />;
}

/**
 * The text of a skill or review agent: Formatted (what opens: the front matter as a quiet block,
 * then the text) or Source (the whole file exactly as downloaded). The choice is the person's own
 * default in this browser, never in the address.
 */
export function SkillText({ text, label, base = 4, tools, before }: { text: string; label: string; base?: number; tools?: React.ReactNode; before?: React.ReactNode }) {
  const [view, setView] = useState<SkillView>(rememberedSkillView);
  const printing = usePrinting(); // a skill prints as formatted text, whatever is shown
  const choose = (v: SkillView) => { setView(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* private mode: it lasts for this page */ } };
  return (
    <div className="skill-text">
      <div className="skill-text-bar">
        {before}
        <div className="seg skill-view" role="group" aria-label="Show the skill">
          {(["formatted", "source"] as const).map((v) => (
            <button key={v} type="button" data-focus-key={`skill-view-${v}`} className={`seg-item ${view === v ? "on" : ""}`} aria-pressed={view === v} onClick={() => choose(v)}>{v === "formatted" ? "Formatted" : "Source"}</button>
          ))}
        </div>
        {tools}
      </div>
      {view === "source" && !printing
        ? <pre className="skill-content" tabIndex={0} aria-label={label}>{text}</pre>
        // formatted, it flows with the page: no Tab stop of its own (its code blocks take one when they scroll)
        : <div className="skill-content skill-formatted" role="group" aria-label={label}><MarkdownText text={text} base={base} frontMatter /></div>}
    </div>
  );
}

/** The two kinds of generated file, with their words and pictures. */
export const SKILL_KIND = { skill: { label: "Skill", icon: Sparkles }, "review-agent": { label: "Review agent", icon: Bot } } as const;

/**
 * Which of a standard's two files is shown: the shared segmented control (`.seg`), as every other
 * "which of these am I looking at" in the app (What readers will see | The skill, Formatted |
 * Source), each with its icon and version.
 */
export function SkillPicker({ files, current, onPick }: { files: { id: string; kind: keyof typeof SKILL_KIND; version?: number }[]; current?: string; onPick: (id: string) => void }) {
  return (
    <div className="seg skill-picker" role="group" aria-label="Which file">
      {files.map((f) => {
        const K = SKILL_KIND[f.kind];
        return (
          <button key={f.id} type="button" data-focus-key={`skill-file-${f.kind}`} className={`seg-item ${current === f.id ? "on" : ""}`} aria-pressed={current === f.id} onClick={() => onPick(f.id)}>
            <K.icon size={15} aria-hidden="true" />{K.label}{f.version !== undefined && <span className="seg-n">v{f.version}</span>}
          </button>
        );
      })}
    </div>
  );
}
