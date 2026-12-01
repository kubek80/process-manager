import { focusSoon } from "../lib/focus";
import { announce, sentences } from "../lib/announce";
import { useCallback, useEffect, useState } from "react";
import { Alert } from "./Alert";
import { Bot, Check, Download, FileText, Pencil, Sparkles } from "lucide-react";
import type { Skill, SkillDetail, TargetKind } from "../types";
import { ApiError, fetchDownload, loadSkill, loadSkills, loadSkillVersion, putSkillExtra } from "../lib/store";
import { GuidanceConflict } from "./GuidanceConflict";
import { PagePrintFoot } from "./Governance";
import { CopyButton, LoadError, Loading, notify, unavailable, UnavailableWhy, whileViewing, VIEWING_WHY } from "./ui";
import { formatDate } from "../lib/dates";
import { useChangeBlocked, usePerms } from "../lib/session";
import { canDraft, type Belongs } from "../lib/rights";
import { href, type SkillView } from "../lib/store";
import { askForWorkbench, withdrawnWords } from "../lib/skillTips";
import { kindNoun } from "../lib/kinds";
import { MarkdownText, SKILL_KIND, SkillPicker, SkillText } from "./SkillText";
import { guidanceBase } from "../lib/markdown";

export { SKILL_KIND, SkillPicker } from "./SkillText";

/** What the file is for, in a sentence for whoever reads the Skills tab. */
export function skillPurpose(kind: keyof typeof SKILL_KIND, sourceKind: TargetKind): string {
  if (kind === "review-agent") return "Lets an AI assistant check a pull request against this standard and point out what does not meet it.";
  return sourceKind === "process"
    ? "Lets an AI coding assistant walk a person through this pattern: it does their steps and says who does the others."
    : "Lets an AI coding assistant write code that meets this standard.";
}

/** The example in an empty box of extra guidance: one that fits the file. */
/** Download: the file of the version shown, saved; a failure said on the page, in words. */
async function downloadSkill(url: string, word: string) {
  try { await fetchDownload(url, word); } catch (e) { notify.error(`The ${word} was not downloaded.`, e); }
}

export function extraPlaceholder(kind: keyof typeof SKILL_KIND, sourceKind: TargetKind): string {
  if (kind === "review-agent") return "e.g. Do not report files under gen/: they are generated.";
  return sourceKind === "process" ? "e.g. Ask for the cost centre before step 1." : "e.g. Generated files under gen/ are exempt.";
}

/**
 * One generated skill or review agent: what to do with it (download, and where to save it), its
 * text, its versions and the hand-written extra guidance. On a document's Skills tab (`onTab`) its
 * head does not repeat the document's title, which the page already shows; `withdrawn` says why
 * it is withdrawn (`withdrawnWords`).
 */
export function SkillPanel({ id, onChanged, onTab, withdrawn, picker, improve, versionAt, onVersion }: {
  id: string; onChanged?: () => void; onTab?: boolean; withdrawn?: string;
  /** The version the address names (left out: the latest); `onVersion` puts the one chosen there (0: the latest). */
  versionAt?: number; onVersion?: (v: number) => void;
  /** The choice between a standard's skill and its review agent, at the start of the toolbar. */
  picker?: React.ReactNode;
  /** "Improve this skill", at the end of the lead. */
  improve?: React.ReactNode;
}) {
  const [detail, setDetail] = useState<SkillDetail | null>(null);
  const [version, setVersion] = useState(0); // 0 = latest
  const [content, setContent] = useState("");
  const [editing, setEditing] = useState(false);
  const [extra, setExtra] = useState("");
  const blocked = useChangeBlocked(); // viewing as somebody else: what is typed stays, Save is unavailable
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  // the guidance as it was when the person opened it, and what is stored now when that changed meanwhile
  const [opened, setOpened] = useState("");
  const [theirs, setTheirs] = useState<string | null>(null);

  const load = useCallback(() => {
    setDetail(null); setVersion(0); setEditing(false); setError(""); setSaveError("");
    loadSkill(id).then((d) => { setDetail(d); setContent(d.content); setExtra(d.skill.extra); setOpened(d.skill.extra); }, (e) => setError(e.message));
  }, [id]);
  useEffect(load, [load]);
  // the version in the address (a link, Back, a reload) is the one shown; one that does not exist is said
  const wanted = versionAt && detail && versionAt !== detail.skill.version ? versionAt : 0;
  useEffect(() => {
    if (!detail || wanted === version) return;
    if (wanted && !detail.versions.some((v) => v.version === wanted)) {
      notify.note(`There is no version ${wanted} of this ${SKILL_KIND[detail.skill.kind].label.toLowerCase()}: the latest is shown.`);
      onVersion?.(0);
      return;
    }
    void show(wanted, false);
  }, [detail, wanted]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <LoadError what="This skill could not be loaded." error={error} onRetry={load} />;
  if (!detail) return <Loading />;
  const { skill, versions, canEdit } = detail;
  const K = SKILL_KIND[skill.kind];
  const word = K.label.toLowerCase();
  const noun = kindNoun(skill.sourceKind);
  const show = async (v: number, chosen = true) => {
    if (v === skill.version) v = 0;
    if (chosen) onVersion?.(v);
    if (v === 0) { setVersion(0); setContent(detail.content); return; }
    // on failure the version that was shown stays: an error is never shown as if it were the skill
    try { const text = await loadSkillVersion(id, v); setVersion(v); setContent(text); } catch (e) { notify.error(`Version ${v} could not be loaded.`, e); }
  };
  // always the version shown, also the latest (a newer one may have been made since the page loaded)
  const downloadUrl = `/api/skills/${skill.id}/download?version=${version || skill.version}`;
  // saved from the guidance the person opened (`from`): two people at once never erase each other's
  const saveExtra = async (from: string = opened) => {
    setSaving(true); setSaveError("");
    try {
      const d = await putSkillExtra(id, extra, from);
      setDetail(d); setContent(d.content); setVersion(0); setEditing(false); setTheirs(null); onChanged?.();
      announce(extra.trim() ? `Saved. The ${word} carries this guidance from now on.` : "Extra guidance removed.");
      // the button that now shows it, brought into view (the skill above may have grown)
      focusSoon(() => { const b = document.querySelector<HTMLElement>(".skill-extra .btn.small"); b?.scrollIntoView({ block: "nearest" }); return b; });
    } catch (e) {
      if (e instanceof ApiError && e.theirs !== undefined) { setTheirs(e.theirs); return; }
      setSaveError((e as Error).message); // what was typed stays in the field
      announce(sentences("The guidance was not saved", (e as Error).message, "What you typed is still here"), "assertive");
    } finally { setSaving(false); }
  };
  const shownVersion = versions.find((v) => v.version === (version || skill.version));

  return (
    <div className="skill-panel">
      {theirs !== null && <GuidanceConflict word={word} mine={extra} theirs={theirs}
        onKeep={() => setTheirs(null)}
        onTheirs={() => { setExtra(theirs); setOpened(theirs); setTheirs(null); }}
        onMine={() => { const now = theirs; setTheirs(null); void saveExtra(now); }} />}
      {!onTab && (
        <header className="skill-head">
          <span className={`skill-icon ${skill.kind}`}><K.icon size={20} /></span>
          <div>
            <span className="eyebrow">{K.label}{!skill.active && " · withdrawn"}</span>
            <h2>{skill.title}</h2>
          </div>
        </header>
      )}
      {/* on paper: which file, of what, which version and when, what it was made from */}
      <div className="print-only-block skill-print-head">
        <p className="skill-print-of">{K.label} of the {noun} “{skill.title.replace(/^(Pattern|Standard|Review): /, "")}”</p>
        <h2>{skill.title}</h2>
        <p>Version {version || skill.version}{shownVersion ? ` · ${formatDate(shownVersion.createdAt)} · ${madeBy(shownVersion, versions, noun)}` : ""}</p>
      </div>
      {!skill.active && <Alert tone="warning" title="Withdrawn">{withdrawn ?? `Its ${noun} is no longer published. Engineers can no longer find or download this skill. The last version is kept for reference.`}</Alert>}

      {/* one lead: what it is for, what to do with it and where it goes, beside the view's one main
          button; a withdrawn skill is only kept for reference, so nothing says to install it */}
      <div className="skill-get">
        <p className="skill-purpose">{skillPurpose(skill.kind, skill.sourceKind)}{" "}
          {skill.active
            ? <>Download it and save it as <code>{skill.path}</code> in your repository: your AI coding assistant finds it there by itself. It is made again each time the {noun} is published or its extra guidance changes.</>
            : <>The last version is kept for reference.</>}
          {improve}</p>
        <a className={`btn ${skill.active ? "primary" : ""}`.trim()} href={downloadUrl} download onClick={(e) => { e.preventDefault(); void downloadSkill(downloadUrl, word); }}>
          <Download size={16} />{!skill.active ? (version ? `Download version ${version} for reference` : "Download for reference") : version ? `Download version ${version}` : "Download"}</a>
      </div>
      {/* one toolbar: which file, which version, how it is shown, Copy */}
      {/* the skill's own heading, one level under the page's: on the tab for screen readers (the tab names it) */}
      {onTab && <h2 className="sr-only">{K.label}: {skill.title}</h2>}
      <SkillText text={content} label={`What the ${word} says`} base={3}
        before={<>
          {picker}
          <label className="skill-version"><span className="skill-version-long" aria-hidden="true">{K.label} version</span><span className="skill-version-short" aria-hidden="true">Version</span>
            <select aria-label={`${K.label} version`} value={version} onChange={(e) => show(Number(e.target.value))}>
              <option value={0}>{skill.version} (latest)</option>
              {/* short options (the version and its day): what made it stands beside the select, as words that wrap */}
              {versions.slice(1).map((v) => <option key={v.version} value={v.version}>{v.version} · {formatDate(v.createdAt)}</option>)}
            </select>
          </label>
          {/* which version of the pattern or standard this text was made from */}
          {shownVersion && <span className="muted small skill-source">{madeBy(shownVersion, versions, noun)}</span>}
        </>}
        tools={<><span className="spacer" /><CopyButton label="Copy" name={`Copy the ${word}${version ? `, version ${version}` : ""}`} copied={`The ${word} is copied.`} text={() => content} /></>} />

      <PagePrintFoot title={skill.title} version={version || skill.version} />
      {/* a reader who cannot add any is not shown an empty section */}
      {(skill.extra || canEdit) && (
        <section className="skill-extra">
          <h3><FileText size={15} aria-hidden="true" />Extra guidance from the owners <span className="muted">kept in every new version of the {word}</span></h3>
          {editing ? (
            <>
              <textarea rows={5} value={extra} maxLength={8000} onChange={(e) => setExtra(e.target.value)} placeholder={extraPlaceholder(skill.kind, skill.sourceKind)} aria-label={`Extra guidance for the ${word}`} />
              {/* a withdrawn skill makes no new version now: the guidance waits for the document to be published again */}
              {!skill.active && <p className="muted small">This {word} is withdrawn: the guidance is kept and goes into it once its {noun} is published again.</p>}
              {saveError && <LoadError what="The guidance was not saved." error={`${saveError} What you typed is still here.`} />}
              <div className="btn-row">
                <button className="btn" {...unavailable(blocked || (saving && "Saving, a moment."), blocked ? VIEWING_WHY : "extra-save-why").props} onClick={() => { if (!saving && !blocked) saveExtra(); }}><Check size={15} />{saving ? "Saving…" : skill.active ? `Save to the published ${word}` : "Save the guidance"}</button>
                <UnavailableWhy id="extra-save-why" reason={blocked || (saving && "Saving, a moment.")} />
                <button className="btn ghost" onClick={() => { setEditing(false); setExtra(skill.extra); setSaveError(""); }}>Cancel</button>
              </div>
            </>
          ) : (
            <>
              {skill.extra ? <div className="skill-extra-text"><MarkdownText text={skill.extra} base={guidanceBase(skill.extra, 3)} /></div> : <p className="muted">None yet. Advice for the AI assistant that has no field in the {noun}.</p>}
              {canEdit && <button className="btn small" onClick={() => { setOpened(skill.extra); setExtra(skill.extra); setEditing(true); }}><Pencil size={14} />{skill.extra ? "Change the guidance" : "Add guidance"}</button>}
            </>
          )}
        </section>
      )}
    </div>
  );
}

/** The Skills tab of a process or a standard: what is generated from it. */
export function SourceSkills({ kind, id, revision, at = {}, onAt }: {
  kind: TargetKind; id: string; revision: unknown;
  /** Which file and version the address names (`#/s/x/skills/review/v2`); `onAt` puts a choice there, in place. */
  at?: SkillView; onAt?: (v: SkillView) => void;
}) {
  const [list, setList] = useState<Skill[] | null>(null);
  const [error, setError] = useState("");
  const open = list?.find((s) => (at.file === "review" ? s.kind === "review-agent" : s.kind === "skill"))?.id ?? null;
  const setOpen = (to: string) => onAt?.(list?.find((s) => s.id === to)?.kind === "review-agent" ? { file: "review" } : {});
  // `revision` changes when the source is saved: reload, the skills have a new version then
  // the skill first, then the review agent
  const pick = (all: Skill[]) => all.filter((s) => s.sourceKind === kind && s.sourceId === id).sort((a, b) => b.kind.localeCompare(a.kind));
  const load = () => { setError(""); loadSkills().then((all) => setList(pick(all)), (e) => setError(e.message)); };
  useEffect(load, [kind, id, revision]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = list?.find((s) => s.id === open) ?? list?.[0];
  // whoever may work on its drafts can improve the skill on the editing screen's workbench
  const perms = usePerms();
  const blocked = useChangeBlocked();
  const improve = canDraft(perms, kind, revision as Belongs | undefined);
  // viewing as somebody else: the link stays where it is, unavailable, with the reason (as Edit does)
  const improveLink = (words: string) => (blocked
    ? <> <button type="button" className="link-btn improve-skill" {...whileViewing(blocked).props}>{words}</button></>
    : <> <a className="improve-skill" href={href({ page: kind === "process" ? "edit-process" : "edit-standard", id })} onClick={() => askForWorkbench(kind, id)}>{words}</a></>);

  if (error) return <LoadError what="The skills could not be loaded." error={error} onRetry={load} />;
  if (!list) return <Loading />;
  if (list.length === 0) return (
    <div className="skills-empty">
      <Sparkles size={22} />
      <p><b>No skill yet.</b> A skill is made when the {kindNoun(kind)} is first published.
        {improve && improveLink("See the skill it will become")}</p>
    </div>
  );
  return (
    <div className="skills-tab">
      {current && <SkillPanel key={current.id} id={current.id} onChanged={load} onTab improve={improve ? improveLink("Improve this skill") : undefined}
        versionAt={at.version} onVersion={(v) => onAt?.({ ...(current.kind === "review-agent" ? { file: "review" as const } : {}), ...(v ? { version: v } : {}) })}
        withdrawn={current.active ? undefined : withdrawnWords(kind, revision as { title?: string; status?: string } | undefined)}
        picker={list.length > 1 ? <SkillPicker files={list} current={current.id} onPick={setOpen} /> : undefined} />}
    </div>
  );
}

/**
 * What made a version of a skill, from what is stored: the version of the pattern or standard it
 * was made from; when the one before was made from the same version, it was made again because its
 * extra guidance (or a name in the lists it shows) changed.
 */
export function madeBy(v: { version: number; sourceVersion: number }, all: { version: number; sourceVersion: number }[], noun: string, short = false): string {
  const before = all.find((x) => x.version === v.version - 1);
  if (before && before.sourceVersion === v.sourceVersion) return short ? "extra guidance or a name changed" : `made again from version ${v.sourceVersion} of the ${noun}: its extra guidance or a name in the lists changed`;
  return short ? `from ${noun} version ${v.sourceVersion}` : `made from version ${v.sourceVersion} of the ${noun}`;
}
