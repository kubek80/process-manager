import { useCallback, useEffect, useState } from "react";
import { Alert } from "./Alert";
import { Bot, Check, Download, FileText, Pencil, Sparkles } from "lucide-react";
import type { Skill, SkillDetail, TargetKind } from "../types";
import { loadSkill, loadSkills, loadSkillVersion, putSkillExtra } from "../lib/store";
import { CopyButton, LoadError, Loading, notify } from "./ui";
import { formatDate } from "../lib/dates";
import { useChangeBlocked, usePerms } from "../lib/session";
import { canDraft, type Belongs } from "../lib/rights";
import { href } from "../lib/store";
import { askForWorkbench, withdrawnWords } from "../lib/skillTips";
import { kindNoun, kindNouns } from "../lib/kinds";
import { MarkdownText, SkillText } from "./SkillText";

export const SKILL_KIND = { skill: { label: "Skill", icon: Sparkles }, "review-agent": { label: "Review agent", icon: Bot } } as const;

/** What the file is for, in a sentence for whoever reads the Skills tab. */
export function skillPurpose(kind: keyof typeof SKILL_KIND, sourceKind: TargetKind): string {
  if (kind === "review-agent") return "Lets an AI assistant check a pull request against this standard and point out what does not meet it.";
  return sourceKind === "process"
    ? "Lets an AI coding assistant walk a person through this pattern: it does their steps and says who does the others."
    : "Lets an AI coding assistant write code that meets this standard.";
}

/** The example in an empty box of extra guidance: one that fits the file. */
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
export function SkillPanel({ id, onChanged, onTab, withdrawn }: { id: string; onChanged?: () => void; onTab?: boolean; withdrawn?: string }) {
  const [detail, setDetail] = useState<SkillDetail | null>(null);
  const [version, setVersion] = useState(0); // 0 = latest
  const [content, setContent] = useState("");
  const [editing, setEditing] = useState(false);
  const [extra, setExtra] = useState("");
  const blocked = useChangeBlocked(); // viewing as somebody else: what is typed stays, Save is unavailable
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setDetail(null); setVersion(0); setEditing(false); setError(""); setSaveError("");
    loadSkill(id).then((d) => { setDetail(d); setContent(d.content); setExtra(d.skill.extra); }, (e) => setError(e.message));
  }, [id]);
  useEffect(load, [load]);

  if (error) return <LoadError what="This skill could not be loaded." error={error} onRetry={load} />;
  if (!detail) return <Loading />;
  const { skill, versions, canEdit } = detail;
  const K = SKILL_KIND[skill.kind];
  const word = K.label.toLowerCase();
  const noun = kindNoun(skill.sourceKind);
  const show = async (v: number) => {
    if (v === 0) { setVersion(0); setContent(detail.content); return; }
    // on failure the version that was shown stays: an error is never shown as if it were the skill
    try { const text = await loadSkillVersion(id, v); setVersion(v); setContent(text); } catch (e) { notify.error(`Version ${v} could not be loaded.`, e); }
  };
  const saveExtra = async () => {
    setSaving(true); setSaveError("");
    try {
      const d = await putSkillExtra(id, extra);
      setDetail(d); setContent(d.content); setVersion(0); setEditing(false); onChanged?.();
    } catch (e) { setSaveError((e as Error).message); /* what was typed stays in the field */ } finally { setSaving(false); }
  };
  const shownVersion = versions.find((v) => v.version === (version || skill.version));

  return (
    <div className="skill-panel">
      <header className="skill-head">
        <span className={`skill-icon ${skill.kind}`}><K.icon size={20} /></span>
        <div>
          {onTab ? <h3>{K.label}{!skill.active && " · withdrawn"}</h3> : <><span className="eyebrow">{K.label}{!skill.active && " · withdrawn"}</span><h3>{skill.title}</h3></>}
          <p className="skill-purpose">{skillPurpose(skill.kind, skill.sourceKind)}</p>
        </div>
      </header>
      {!skill.active && <Alert tone="warning" title="Withdrawn">{withdrawn ?? `Its ${noun} is no longer published. Engineers can no longer find or download this skill. The last version is kept for reference.`}</Alert>}

      {/* the one thing an engineer needs: download it and where to save it, unfolded beside the button */}
      <div className="skill-get">
        <a className="btn" href={`/api/skills/${skill.id}/download${version ? `?version=${version}` : ""}`} download><Download size={16} />{version ? `Download version ${version}` : "Download"}</a>
        <p>Save it as <code>{skill.path}</code> in your repository. Your AI coding assistant finds it there by itself; download it again after the {noun} changes.</p>
      </div>
      <div className="skill-bar">
        <label className="skill-version">{K.label} version
          <select value={version} onChange={(e) => show(Number(e.target.value))}>
            <option value={0}>{skill.version} (latest)</option>
            {versions.slice(1).map((v) => <option key={v.version} value={v.version}>{v.version} · {formatDate(v.createdAt)}</option>)}
          </select>
        </label>
        {/* which version of the pattern or standard this text was made from */}
        {shownVersion && <span className="muted small skill-source">made from version {shownVersion.sourceVersion} of the {noun}</span>}
        <span className="spacer" />
        <CopyButton label="Copy" text={() => content} />
      </div>
      <SkillText text={content} label={`What the ${word} says`} />

      {/* a reader who cannot add any is not shown an empty section */}
      {(skill.extra || canEdit) && (
        <section className="skill-extra">
          <h4><FileText size={15} />Extra guidance from the owners <span className="muted">kept in every new version of the {word}</span></h4>
          {editing ? (
            <>
              <textarea rows={5} value={extra} maxLength={8000} onChange={(e) => setExtra(e.target.value)} placeholder={extraPlaceholder(skill.kind, skill.sourceKind)} aria-label={`Extra guidance for the ${word}`} />
              {/* a withdrawn skill makes no new version now: the guidance waits for the document to be published again */}
              {!skill.active && <p className="muted small">This {word} is withdrawn: the guidance is kept and goes into it once its {noun} is published again.</p>}
              {saveError && <LoadError what="The guidance was not saved." error={`${saveError} What you typed is still here.`} />}
              <div className="btn-row">
                <button className="btn" disabled={saving || !!blocked} title={blocked || undefined} onClick={saveExtra}><Check size={15} />{skill.active ? `Save to the published ${word}` : "Save the guidance"}</button>
                <button className="btn ghost" onClick={() => { setEditing(false); setExtra(skill.extra); setSaveError(""); }}>Cancel</button>
              </div>
            </>
          ) : (
            <>
              {skill.extra ? <div className="skill-extra-text"><MarkdownText text={skill.extra} base={5} /></div> : <p className="muted">None yet. Advice for the AI assistant that has no field in the {noun}.</p>}
              {canEdit && <button className="btn small" onClick={() => setEditing(true)}><Pencil size={14} />{skill.extra ? "Change" : "Add guidance"}</button>}
            </>
          )}
        </section>
      )}
    </div>
  );
}

/** The Skills tab of a process or a standard: what is generated from it. */
export function SourceSkills({ kind, id, revision }: { kind: TargetKind; id: string; revision: unknown }) {
  const [list, setList] = useState<Skill[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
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
    ? <> <button type="button" className="link-btn improve-skill" disabled title={blocked} aria-disabled="true">{words}</button></>
    : <> <a className="improve-skill" href={href({ page: kind === "process" ? "edit-process" : "edit-standard", id })} onClick={() => askForWorkbench(kind, id)}>{words}</a></>);

  if (error) return <LoadError what="The skills could not be loaded." error={error} onRetry={load} />;
  if (!list) return <Loading />;
  if (list.length === 0) return (
    <div className="skills-empty">
      <Sparkles size={22} />
      <p><b>No skill yet.</b> A skill is made when the {kindNoun(kind)} is published. Drafts and retired {kindNouns(kind)} have none.
        {improve && improveLink("See the skill it will become")}</p>
    </div>
  );
  return (
    <div className="skills-tab">
      <p className="lead small">{kind === "process"
        ? "Download the skill so that an AI coding assistant follows this pattern for you."
        : list.length > 1
        ? "Download the skill so that an AI coding assistant meets this standard while it writes code, or the review agent so that it checks pull requests against it."
        : "Download the skill so that an AI coding assistant meets this standard while it writes code."} {list.length > 1 ? "Both are" : "It is"} made again each time the {kindNoun(kind)} is published.
        {improve && improveLink("Improve this skill")}</p>
      {/* a choice only when there is one to make: a pattern has one file */}
      {list.length > 1 && <div className="skill-picker" role="tablist" aria-label="Files">
        {list.map((s) => {
          const K = SKILL_KIND[s.kind];
          return (
            <button key={s.id} role="tab" aria-selected={current?.id === s.id} className={current?.id === s.id ? "on" : ""} onClick={() => setOpen(s.id)}>
              <K.icon size={16} />{K.label}<span>v{s.version}</span>
            </button>
          );
        })}
      </div>}
      {current && <SkillPanel key={current.id} id={current.id} onChanged={load} onTab
        withdrawn={current.active ? undefined : withdrawnWords(kind, revision as { title?: string; status?: string } | undefined)} />}
    </div>
  );
}
