import { useEffect, useRef, useState } from "react";
import { Bot, Check, FileText, Lightbulb, Pencil, Sparkles } from "lucide-react";
import type { SkillPreview, TargetKind } from "../types";
import { ApiError, previewSkill, putSkillExtra } from "../lib/store";
import { kindNoun } from "../lib/kinds";
import type { SkillTip } from "../lib/skillTips";
import { useChangeBlocked } from "../lib/session";
import { MarkdownText, SkillText } from "./SkillText";
import { CopyButton } from "./ui";

/** How long after the last change the preview is asked for again. */
export const PREVIEW_PAUSE = 700;

/**
 * The skill workbench of the editing screen: the skill (and for a standard its review agent) as it
 * would be generated from what is on the screen now, made by the server's generator and shown
 * formatted; what would make it better, each tip going to its field; and its extra guidance.
 * Nothing here is saved with the document: the preview stores nothing.
 */
export function SkillWorkbench({ kind, doc, state, tips, goTo }: {
  kind: TargetKind;
  /** The document as edited now. */
  doc: { id: string } & Record<string, unknown>;
  /** The stored document: never published, published (there is a skill to compare with), or retired (its skill is withdrawn). */
  state: "draft" | "published" | "retired";
  tips: SkillTip[];
  goTo: (path: string) => void;
}) {
  const noun = kindNoun(kind);
  const [preview, setPreview] = useState<SkillPreview | null>(null);
  const [problem, setProblem] = useState<{ text: string; retry: boolean } | null>(null);
  const [updating, setUpdating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const asked = useRef(0);
  const text = JSON.stringify(doc);
  // asked again a moment after the last change; an answer to an older question is dropped
  useEffect(() => {
    const n = ++asked.current;
    setUpdating(true);
    const t = setTimeout(() => {
      previewSkill(kind, doc.id, JSON.parse(text)).then(
        (p) => { if (n !== asked.current) return; setPreview(p); setProblem(null); setUpdating(false); },
        (e: ApiError) => {
          if (n !== asked.current) return;
          // the document cannot be read as a skill yet: the server's sentence about it; anything else
          // is the workbench's own trouble, which never touches the person's work
          setProblem(e.status === 400 ? { text: e.message, retry: false } : { text: "The skill could not be made just now. Your work on this screen is not affected.", retry: true });
          setUpdating(false);
        },
      );
    }, preview ? PREVIEW_PAUSE : 0);
    return () => clearTimeout(t);
  }, [kind, doc.id, text, refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  const files = preview?.files ?? [];
  const file = files.find((f) => f.id === open) ?? files[0];
  return (
    <div className="workbench">
      <p className="workbench-lead">The skill an AI assistant gets from this {noun}, as it would be made from what is on the screen now. It is made again a moment after each change; it is not saved with the draft.</p>

      <section className="workbench-tips" aria-labelledby="wb-tips">
        <h2 id="wb-tips"><Lightbulb size={16} aria-hidden="true" />To make the skill better</h2>
        {tips.length === 0
          ? <p className="workbench-none"><Check size={15} aria-hidden="true" />The skill has what it needs from this {noun}.</p>
          : (
            <>
              <p className="workbench-tips-lead">Not needed to save or publish: each is something the skill would use if the {noun} said it.</p>
              <ul>
                {tips.map((t) => (
                  <li key={t.key}><button type="button" className="workbench-tip" onClick={() => goTo(t.path)}>
                    <b>{t.where}</b><span>{t.text}</span>
                  </button></li>
                ))}
              </ul>
            </>
          )}
      </section>

      <section className="workbench-skill" aria-labelledby="wb-skill">
        <h2 id="wb-skill">The skill</h2>
        <p className="workbench-state" role="status">
          {updating ? "Updating…" : problem ? "" : !preview ? "" : files.length === 0 ? "" : state === "draft"
            ? `This is what the skill will say once the ${noun} is published.`
            : state === "retired" ? `The ${noun} is retired, so people have no skill from it. This is what it would say if the ${noun} were brought back.`
            : !file?.published ? `This ${file?.kind === "review-agent" ? "review agent" : "skill"} is new: people get it once the changes are published.`
            : file.same ? "Same as the published skill." : "Differs from the published skill: people get this once the changes are published."}
        </p>
        {problem && (
          <p className="workbench-problem">{preview ? "Showing the last skill that could be made. " : ""}{problem.text}
            {problem.retry && <> <button type="button" className="btn small" onClick={() => setRefresh((n) => n + 1)}>Try again</button></>}</p>
        )}
        {preview && files.length === 0 && <p className="workbench-none">{preview.reason}</p>}
        {files.length > 1 && (
          <div className="skill-picker" role="tablist" aria-label="Files">
            {files.map((f) => {
              const Icon = f.kind === "review-agent" ? Bot : Sparkles;
              return <button key={f.id} type="button" role="tab" aria-selected={file?.id === f.id} className={file?.id === f.id ? "on" : ""} onClick={() => setOpen(f.id)}><Icon size={16} />{f.kind === "review-agent" ? "Review agent" : "Skill"}</button>;
            })}
          </div>
        )}
        {file && <SkillText key={file.id} text={file.content} label={`The ${file.kind === "review-agent" ? "review agent" : "skill"} as it would be made now`}
          tools={<CopyButton label="Copy" text={() => file.content} />} />}
      </section>

      {file && <ExtraGuidance key={file.id} fileId={file.id} extra={file.extra} published={file.published} retired={state === "retired"} canEdit={!!preview?.canEditExtra} noun={noun}
        onSaved={() => setRefresh((n) => n + 1)} />}
    </div>
  );
}

/** The extra guidance of one file: written here by whoever may write it, saved to the published skill at once. */
function ExtraGuidance({ fileId, extra, published, retired, canEdit, noun, onSaved }: {
  fileId: string; extra: string; published: boolean; retired: boolean; canEdit: boolean; noun: string; onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(extra);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const blocked = useChangeBlocked();
  const save = async () => {
    setSaving(true); setError("");
    try { await putSkillExtra(fileId, value); setEditing(false); onSaved(); } catch (e) { setError(`${(e as Error).message} What you typed is still here.`); } finally { setSaving(false); }
  };
  return (
    <section className="skill-extra workbench-extra" aria-labelledby="wb-extra">
      <h2 id="wb-extra"><FileText size={15} aria-hidden="true" />Extra guidance</h2>
      {retired
        ? <p className="muted">The {noun} is retired: its extra guidance is kept and used again if it is brought back.</p>
        : !published
        ? <p className="muted">Extra guidance can be added once the {noun} is published and has a skill.</p>
        : <p className="muted">Unlike the rest of this screen, extra guidance does not wait for Publish: it is saved to the published skill at once.</p>}
      {editing ? (
        <>
          <textarea rows={5} value={value} maxLength={8000} onChange={(e) => setValue(e.target.value)} aria-label="Extra guidance" placeholder="e.g. Generated files under gen/ are exempt." />
          {error && <p className="workbench-problem">{error}</p>}
          <div className="btn-row">
            <button type="button" className="btn primary" disabled={saving || !!blocked} title={blocked || undefined} onClick={save}><Check size={15} />Save to the published skill</button>
            <button type="button" className="btn ghost" onClick={() => { setEditing(false); setValue(extra); setError(""); }}>Cancel</button>
          </div>
        </>
      ) : (
        <>
          {extra ? <div className="skill-extra-text"><MarkdownText text={extra} base={5} /></div> : published && <p className="muted">None.</p>}
          {published && canEdit && <button type="button" className="btn small" onClick={() => { setValue(extra); setEditing(true); }}><Pencil size={14} />{extra ? "Change" : "Add guidance"}</button>}
          {published && !canEdit && <p className="muted small">Editors and the owners of its platform or practice write it.</p>}
        </>
      )}
    </section>
  );
}
