import { announce, sentences } from "../lib/announce";
import { focusSoon } from "../lib/focus";
import { useEffect, useId, useRef, useState } from "react";
import { Bot, Check, ChevronRight, FileText, Lightbulb, Pencil } from "lucide-react";
import type { SkillPreview, SkillPreviewFile, TargetKind } from "../types";
import { ApiError, previewSkill, putSkillExtra, SIGNED_IN } from "../lib/store";
import { kindNoun } from "../lib/kinds";
import { groupTips, placesOf, TIP_GROUPS_SHOWN, TIP_PLACES_SHOWN, type SkillTip, type TipGroupShown } from "../lib/skillTips";
import { useChangeBlocked } from "../lib/session";
import { MarkdownText, SkillPicker, SkillText } from "./SkillText";
import { guidanceBase } from "../lib/markdown";
import { CopyButton, scrollBehavior, unavailable, UnavailableWhy, VIEWING_WHY } from "./ui";
import { GuidanceConflict } from "./GuidanceConflict";
import { placeInView } from "../lib/fieldMarks";

/** How long after the last change the preview is asked for again. */
export const PREVIEW_PAUSE = 700;

/**
 * The skill workbench of the editing screen: the skill (and for a standard its review agent) as it
 * would be generated from what is on the screen now, made by the server's generator and shown
 * formatted; what would make it better, grouped by what is missing, each place going to its field;
 * and the extra guidance of each file. Nothing here is saved with the document: the preview stores
 * nothing.
 */
export function SkillWorkbench({ kind, doc, state, tips, goTo, changes, here }: {
  kind: TargetKind;
  /** What is selected on the screen: its part of the skill is brought into view and marked quietly. */
  here?: { requirement: string } | { step: number };
  /** The document as edited now. */
  doc: { id: string } & Record<string, unknown>;
  /** The stored document: never published, published (there is a skill to compare with), or retired (its skill is withdrawn). */
  state: "draft" | "published" | "retired";
  tips: SkillTip[];
  goTo: (path: string) => void;
  /** What readers will see differently, in the Publish dialog's own sentences (`publishList`): "What changed" when the skill differs. */
  changes?: string[];
}) {
  const noun = kindNoun(kind);
  const [preview, setPreview] = useState<SkillPreview | null>(null);
  const [problem, setProblem] = useState<{ text: string; retry: boolean } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [allTips, setAllTips] = useState(false);
  const asked = useRef(0);
  // signed in again after the session ended: the preview is asked for again by itself
  useEffect(() => {
    const again = () => setRefresh((n) => n + 1);
    window.addEventListener(SIGNED_IN, again);
    return () => window.removeEventListener(SIGNED_IN, again);
  }, []);
  const text = JSON.stringify(doc);
  // "Updating…" while the answer in hand is for another text: worked out while drawing, never set
  // by the effect itself (an effect that sets state on every key press piles up React's updates
  // while somebody types fast: error 185, a lost key)
  const asking = `${kind}/${doc.id}/${refresh}/${text}`;
  const [answered, setAnswered] = useState("");
  const updating = answered !== asking;
  // asked again a moment after the last change; an answer to an older question is dropped
  useEffect(() => {
    const n = ++asked.current;
    const t = setTimeout(() => {
      previewSkill(kind, doc.id, JSON.parse(text)).then(
        (p) => { if (n !== asked.current) return; setPreview(p); setProblem(null); setAnswered(asking); },
        (e: ApiError) => {
          if (n !== asked.current) return;
          // the document cannot be read as a skill yet: the server's sentence about it; anything else
          // is the workbench's own trouble, which never touches the person's work
          setProblem(e.status === 400 ? { text: e.message, retry: false } : { text: "The skill could not be made just now. Your work on this screen is not affected.", retry: true });
          setAnswered(asking);
        },
      );
    }, preview ? PREVIEW_PAUSE : 0);
    return () => clearTimeout(t);
  }, [kind, doc.id, text, refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  // the part of the skill of what is selected (a requirement, a step), found by the generator's own
  // structure: a requirement's heading starts with its id, a step is its number's item of the steps;
  // brought into view in the column and marked quietly, only when the selection changes
  const hereKey = here ? JSON.stringify(here) : "";
  const shownFor = useRef("");
  useEffect(() => {
    if (!hereKey || hereKey === shownFor.current || !preview) return;
    shownFor.current = hereKey;
    const at = skillPart(here!);
    if (!at) return;
    at.scrollIntoView({ block: "start", behavior: scrollBehavior() });
    at.classList.remove("skill-here"); void at.offsetWidth; at.classList.add("skill-here");
    window.setTimeout(() => at.classList.remove("skill-here"), 2400);
  }, [hereKey, preview]); // eslint-disable-line react-hooks/exhaustive-deps
  const files = preview?.files ?? [];
  const file = files.find((f) => f.id === open) ?? files[0];
  const word = (f?: SkillPreviewFile) => (f?.kind === "review-agent" ? "review agent" : "skill");
  const groups = groupTips(tips);
  const shown = allTips ? groups : groups.slice(0, TIP_GROUPS_SHOWN);
  const changed = state === "published" && file?.published && !file.same ? changes ?? [] : [];
  const canWrite = state === "published" && !!preview?.canEditExtra && files.some((f) => f.published);
  // to the extra guidance: the first file's box opens, and it and its buttons come into view
  const [wantExtra, setWantExtra] = useState(0);
  const toExtra = () => setWantExtra((n) => n + 1);
  const toSkill = () => {
    const h = document.getElementById("wb-skill");
    if (!h) return;
    h.scrollIntoView({ block: "start", behavior: scrollBehavior() });
    h.focus({ preventScroll: true });
  };
  return (
    <div className="workbench">
      <p className="workbench-lead">{kind === "standard"
        ? <>A skill is a file engineers download from this standard’s Skills tab, so that their AI coding assistant meets the standard while it writes code. When requirements say what a violation looks like, there is also a review agent: a second file, for an assistant that checks pull requests against the standard. Below, both are shown as they would be made from what is on this screen now. Engineers get them when you publish.</>
        : <>A skill is a file engineers download from this pattern’s Skills tab, so that their AI coding assistant follows the pattern for them. Below is the skill as it would be made from what is on this screen now. Engineers get it when you publish.</>}</p>

      <section className="workbench-tips" aria-labelledby="wb-tips">
        <h2 id="wb-tips"><Lightbulb size={16} aria-hidden="true" />To make the skill better</h2>
        {tips.length === 0
          ? <p className="workbench-none"><Check size={15} aria-hidden="true" />The skill has what it needs from this {noun}.</p>
          : (
            <>
              <p className="workbench-tips-lead">None of these is needed to save or publish. Each place goes to its field.{" "}
                {/* the skill is one key away, however many tips there are */}
                <button type="button" className="link-btn workbench-to-skill" onClick={toSkill}>To the skill</button></p>
              {shown.filter((g) => !g.agent).map((g) => <TipGroupView key={g.group} g={g} goTo={goTo} />)}
              {shown.some((g) => g.agent) && <h3 className="workbench-tips-agent"><Bot size={14} aria-hidden="true" />For the review agent</h3>}
              {shown.filter((g) => g.agent).map((g) => <TipGroupView key={g.group} g={g} goTo={goTo} />)}
              {groups.length > TIP_GROUPS_SHOWN && (
                <button type="button" className="btn small workbench-more" aria-expanded={allTips} onClick={() => setAllTips(!allTips)}>
                  {allTips ? "Show fewer" : `Show all ${tips.length} tips`}</button>
              )}
            </>
          )}
        {canWrite && <p className="workbench-to-extra">Something the assistant should know that no field holds? <button type="button" className="btn small" onClick={toExtra}><FileText size={14} aria-hidden="true" />Add extra guidance</button></p>}
      </section>

      <section className="workbench-skill" aria-labelledby="wb-skill">
        <h2 id="wb-skill" tabIndex={-1}>The skill</h2>
        <p className="workbench-state" role="status">
          {updating ? "Updating…" : problem ? "" : !preview ? "" : files.length === 0 ? "" : state === "draft"
            ? `This is what the ${files.length > 1 ? "skill and the review agent" : "skill"} will say once the ${noun} is published.`
            : state === "retired" ? `The ${noun} is retired, so people have no skill from it. This is what it would say if the ${noun} were brought back.`
            : !file?.published ? `This ${word(file)} is new: people get it once the changes are published.`
            : file.same ? `Same as the published ${word(file)}.` : `Differs from the published ${word(file)}: people get this once the changes are published.`}
        </p>
        {!updating && changed.length > 0 && (
          <details className="workbench-changes">
            <summary><ChevronRight size={14} aria-hidden="true" className="disclosure-chevron" />What changed</summary>
            <ul>{changed.map((c, i) => <li key={i}>{c}</li>)}</ul>
          </details>
        )}
        {/* while a new try is on its way, the previous failure is not said beside "Updating…" */}
        {problem && !updating && (
          <p className="workbench-problem">{preview ? "Showing the last skill that could be made. " : ""}{problem.text}
            {problem.retry && <> <button type="button" className="btn small" onClick={() => setRefresh((n) => n + 1)}>Try again</button></>}</p>
        )}
        {preview && files.length === 0 && <p className="workbench-none">{preview.reason}</p>}
        {/* not drawn again for the other file: the switch keeps the keyboard */}
        {file && <SkillText text={file.content} label={`The ${word(file)} as it would be made now`} base={3}
          before={files.length > 1 ? <SkillPicker files={files} current={file.id} onPick={setOpen} /> : undefined}
          tools={<CopyButton label="Copy" name={`Copy the ${word(file)}`} copied={file.same ? `The ${word(file)} is copied.` : `A preview of the ${word(file)} is copied; it is not published yet.`} text={() => file.content} />} />}
      </section>

      {files.length > 0 && (
        <section className="skill-extra workbench-extra" aria-labelledby="wb-extra">
          <h2 id="wb-extra" tabIndex={-1}><FileText size={15} aria-hidden="true" />{files.length > 1 ? "Extra guidance" : "Extra guidance for the skill"}</h2>
          <p className="muted">{state === "retired"
            ? `Advice for the AI assistant that has no field in the ${noun}. The ${noun} is retired: its extra guidance is kept and used again if it is brought back.`
            : state === "draft"
            ? `Advice for the AI assistant that has no field in the ${noun}. It belongs to the skill, so it can be added once the ${noun} is published and has one.`
            : `Advice for the AI assistant that has no field in the ${noun}. It belongs to the published ${files.length > 1 ? "file" : "skill"}, not to the ${noun}, so it is added as soon as you save it, without Publish.`}</p>
          {state !== "draft" && files.map((f) => (
            <ExtraGuidance key={f.id} fileId={f.id} word={word(f)} own={files.length > 1} extra={f.extra} published={f.published} retired={state === "retired"}
              canEdit={!!preview?.canEditExtra} open={f.id === files.find((x) => x.published)?.id ? wantExtra : 0} placeholder={kind === "process" ? "e.g. Ask for the cost centre before step 1." : f.kind === "review-agent" ? "e.g. Do not report files under gen/: they are generated." : "e.g. Generated files under gen/ are exempt."}
              onSaved={() => setRefresh((n) => n + 1)} />
          ))}
        </section>
      )}
    </div>
  );
}

/** One kind of tip: its sentence once, then the places it applies to, each a button to its field. */
function TipGroupView({ g, goTo }: { g: TipGroupShown; goTo: (path: string) => void }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const { shown, more } = placesOf(g.tips, open);
  return (
    <div className="tip-group">
      <p id={id}>{g.text}</p>
      <ul className="tip-places" ref={list}>
        {shown.map((t) => <li key={t.key}><button type="button" className="workbench-tip" aria-describedby={id} title={t.where} onClick={() => goTo(t.path)}>{t.where}</button></li>)}
        {/* opens in place; the keyboard goes on to the first place it showed */}
        {more > 0 && <li><button type="button" className="btn small ghost tip-more" onClick={() => {
          setOpen(true);
          focusSoon(() => list.current?.querySelectorAll<HTMLElement>(".workbench-tip")[TIP_PLACES_SHOWN] ?? null);
        }}>and {more} more</button></li>}
      </ul>
    </div>
  );
}

/**
 * The extra guidance of one file, named after it ("Extra guidance for the review agent" when the
 * standard has both): written here by whoever may write it, saved to that published file at once.
 */
function ExtraGuidance({ fileId, word, own, extra, published, retired, canEdit, placeholder, onSaved, open }: {
  fileId: string; word: string; own: boolean; extra: string; published: boolean; retired: boolean; canEdit: boolean; placeholder: string; onSaved: () => void;
  /** Counts the requests to open it ("Add extra guidance" beside the tips): each opens it and brings its box and buttons into view. */
  open?: number;
}) {
  const [editing, setEditing] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const scroll = useRef(false);
  useEffect(() => {
    if (!open || !published || retired || !canEdit) return;
    scroll.current = true;
    setEditing(true);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  // once the box is shown: it and its buttons come into view, and it takes the keyboard
  useEffect(() => {
    if (!editing || !scroll.current) return;
    scroll.current = false;
    if (box.current) placeInView(box.current, "end", scrollBehavior());
    box.current?.querySelector("textarea")?.focus({ preventScroll: true });
  }, [editing]);
  const [value, setValue] = useState(extra);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const blocked = useChangeBlocked();
  const name = `Extra guidance for the ${word}`;
  // the guidance as it was when the person opened it; what is stored now when it changed meanwhile
  const [opened, setOpened] = useState(extra);
  const [theirs, setTheirs] = useState<string | null>(null);
  const save = async (from: string = opened) => {
    setSaving(true); setError("");
    try {
      await putSkillExtra(fileId, value, from); setEditing(false); setTheirs(null); onSaved();
      // said, and the keyboard on the button that now shows it ("Change the guidance for the skill"),
      // brought into view: the skill above may have grown
      announce(value.trim() ? `Saved. The ${word} carries this guidance from now on.` : "Extra guidance removed.");
      focusSoon(() => { const b = box.current?.querySelector<HTMLElement>(".btn.small"); b?.scrollIntoView({ block: "nearest" }); return b; });
    } catch (e) {
      if (e instanceof ApiError && e.theirs !== undefined) { setTheirs(e.theirs); return; }
      // said every time, and the keyboard stays on Save (it was never disabled under it)
      setError(sentences((e as Error).message, "What you typed is still here"));
      announce(sentences("The guidance was not saved", (e as Error).message, "What you typed is still here"), "assertive");
    } finally { setSaving(false); }
  };
  return (
    <div ref={box} className="workbench-extra-file" role="group" aria-label={name}>
      {theirs !== null && <GuidanceConflict word={word} mine={value} theirs={theirs}
        onKeep={() => setTheirs(null)}
        onTheirs={() => { setValue(theirs); setOpened(theirs); setTheirs(null); }}
        onMine={() => { const now = theirs; setTheirs(null); void save(now); }} />}
      {own && <h3>{name}</h3>}
      {!published && !retired && <p className="muted">Can be added once the {word} is published.</p>}
      {editing ? (
        <>
          <textarea rows={5} value={value} maxLength={8000} onChange={(e) => setValue(e.target.value)} aria-label={name} placeholder={placeholder} />
          {error && <p className="workbench-problem">{error}</p>}
          <div className="btn-row">
            <button type="button" className="btn" {...unavailable(blocked || (saving && "Saving, a moment."), blocked ? VIEWING_WHY : `${fileId}-save-why`).props} onClick={() => { if (!saving && !blocked) save(); }}><Check size={15} />{saving ? "Saving…" : `Save to the published ${word}`}</button>
            <UnavailableWhy id={`${fileId}-save-why`} reason={blocked || (saving && "Saving, a moment.")} />
            <button type="button" className="btn ghost" onClick={() => { setEditing(false); setValue(extra); setError(""); }}>Cancel</button>
          </div>
        </>
      ) : (
        <>
          {extra ? <div className="skill-extra-text"><MarkdownText text={extra} base={guidanceBase(extra, own ? 3 : 2)} /></div> : published && canEdit && <p className="muted">None yet.</p>}
          {published && !retired && canEdit && <button type="button" className="btn small" onClick={() => { setValue(extra); setOpened(extra); setEditing(true); }}><Pencil size={14} />{extra ? `Change the guidance for the ${word}` : `Add guidance for the ${word}`}</button>}
          {published && !canEdit && !extra && <p className="muted small">None. Editors and the owners of its platform or practice write it.</p>}
        </>
      )}
    </div>
  );
}

/** The element of the formatted skill shown in the workbench that is about a requirement or a step. */
function skillPart(here: { requirement: string } | { step: number }): HTMLElement | null {
  const root = document.querySelector<HTMLElement>(".workbench-skill .skill-formatted .markdown");
  if (!root) return null;
  if ("requirement" in here) {
    return [...root.querySelectorAll<HTMLElement>(".md-h")].find((h) => (h.textContent ?? "").trim().startsWith(`${here.requirement} ·`)) ?? null;
  }
  const steps = [...root.querySelectorAll<HTMLElement>(".md-h")].find((h) => (h.textContent ?? "").trim() === "Steps");
  const list = steps?.nextElementSibling;
  return list?.tagName === "OL" ? (list.children[here.step - 1] as HTMLElement | undefined) ?? null : null;
}
