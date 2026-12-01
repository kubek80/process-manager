import { useContext, useEffect, useId, useRef, useState } from "react";
import { Bot, Check, ChevronDown, ChevronRight, Eye, Flag, Plus, Workflow, X } from "lucide-react";
import type { Feedback, Issue, Level, Process, Requirement, Severity, Standard, VerificationMethod } from "../types";
import { go, href } from "../lib/store";
import { standardTarget } from "./Feedback";
import { DimTags, DimsEditor } from "./Governance";
import { DeleteButton, EditSection, FieldsHead, ItemFeedback, ItemIssues, selectExample, Visiting } from "./EditFrame";
import { visitedKey } from "../lib/editing";
import { EXAMPLE } from "../lib/edit";
import { CopyButton, Field } from "./ui";
import { LevelBars, LevelMark } from "./marks";

export const LEVEL: Record<Level, { label: string; hint: string }> = {
  must: { label: "Must", hint: "Mandatory. Deviating needs an exception." },
  should: { label: "Should", hint: "Expected. Deviate only with a good reason." },
  may: { label: "May", hint: "Optional good practice." },
};
export const METHOD: Record<VerificationMethod, string> = { automated: "Checked automatically", review: "Checked in code review", manual: "Checked by a person" };
export const defaultSeverity = (l: Level): Severity => (l === "must" ? "blocker" : l === "should" ? "warning" : "info");

/**
 * One requirement as readers see it. On the reader's page it has a button to report a problem;
 * on the editing screen (`onSelect`) the whole card selects it for its fields.
 */
export function RequirementCard({ r, standard, processes, applies, flags, selected, onReport, onSelect, linkable }: {
  r: Requirement; standard: Standard; processes: Process[]; applies: boolean; flags: number; selected: boolean;
  onReport?: () => void; onSelect?: () => void;
  /** On the reader's page: a visible "Copy link" to this requirement, through the one copy mechanism. */
  linkable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const helper = r.processId ? processes.find((p) => p.id === r.processId) : undefined;
  const narrowed = !!(r.tiers?.length || r.languages?.length || r.environments?.length);
  if (!applies) {
    return (
      <li id={`req-${r.id}`} className="req na">
        <span className="req-title">{r.title}</span><span className="req-id">{r.id}</span>
        <span className="req-na">Does not apply to your application</span>
      </li>
    );
  }
  return (
    <li id={`req-${r.id}`} className={`req ${r.level} ${selected ? "selected" : ""} ${onSelect ? "selectable" : ""}`} onClick={onSelect}>
      <header className="req-head">
        <LevelMark level={r.level} title={LEVEL[r.level].hint} className="req-level" />
        <h3 className="req-title">{onSelect ? <button className="req-select" aria-pressed={selected} onClick={(e) => { e.stopPropagation(); onSelect(); }}>{r.title || "(no name yet)"}</button> : r.title}</h3>
        {/* the code after the name, quietly: people quote it in reviews and search by it */}
        <span className="req-id">{r.id}</span>
        <span className="spacer" />
        {onReport
          ? <button className={`report ${flags ? "has" : ""}`} onClick={(e) => { e.stopPropagation(); onReport(); }} title={flags ? `${flags} open feedback · Report a problem with this requirement` : "Report a problem with this requirement"}
              aria-label={`${flags ? `${flags} open feedback. ` : ""}Report a problem with requirement ${r.id}`}><Flag size={14} />{flags || ""}</button>
          : flags > 0 && <span className="report has" title={`${flags} open feedback`}><Flag size={14} />{flags}</span>}
      </header>
      <p className="req-statement typed">{r.statement}</p>
      {r.rationale && <p className="req-why typed"><b>Why</b> {r.rationale}</p>}
      {!!r.guidance?.length && (
        <div className="req-block"><b>How to comply</b>
          <ul>{r.guidance.map((g, i) => <li key={i}>{g}</li>)}</ul>
        </div>
      )}
      {(!!r.examples?.good?.length || !!r.examples?.bad?.length) && (
        <div className="req-examples">
          {r.examples?.good?.map((e, i) => <figure key={`g${i}`} className="good"><figcaption><Check size={12} strokeWidth={3} />Good</figcaption><pre>{e}</pre></figure>)}
          {r.examples?.bad?.map((e, i) => <figure key={`b${i}`} className="bad"><figcaption><X size={12} strokeWidth={3} />Bad</figcaption><pre>{e}</pre></figure>)}
        </div>
      )}
      <footer className="req-foot">
        <span className={`req-check ${r.verification.method}`} title={r.verification.description}>
          {r.verification.method === "automated" ? <Bot size={13} /> : <Eye size={13} />}{METHOD[r.verification.method]}{r.verification.description && <em>{r.verification.description}</em>}
        </span>
        {narrowed && <span className="req-only">Only for <DimTags doc={r} compact /></span>}
        {linkable && <span className="req-link"><CopyButton label="Copy link" name={`Copy the link to requirement ${r.id}`} copied={`The link to ${r.id} is copied.`}
          text={() => `${location.origin}${location.pathname}${href({ page: "standard", id: standard.id, tab: "doc", item: r.id })}`} /></span>}
        {r.processId && (
          <button className="prereq-link" disabled={!helper || (!!onSelect && !linkable)} onClick={(e) => { e.stopPropagation(); if (helper) go({ page: "process", id: helper.id, tab: "flow" }); }}>
            <Workflow size={13} />{helper ? <>How: {helper.title}</> : <>Pattern “{r.processId}” not described yet</>}
          </button>
        )}
        {r.review && (
          <button className="req-toggle" onClick={(e) => { e.stopPropagation(); setOpen(!open); }} aria-expanded={open} aria-controls={`look-for-${r.id}`}
            aria-label={`What reviewers look for: ${r.id}`}>
            {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}What reviewers look for
          </button>
        )}
      </footer>
      {open && r.review && (
        <div className="req-review" id={`look-for-${r.id}`}>
          <ul>{r.review.lookFor.map((l, i) => <li key={i}>{l}</li>)}</ul>
          <p className="muted small">Reported as <b>{r.review.severity ?? defaultSeverity(r.level)}</b>{r.review.paths?.length ? <> in <code>{r.review.paths.join("  ")}</code></> : " in any changed file"}. The review agent generated from “{standard.title}” checks exactly this.</p>
        </div>
      )}
    </li>
  );
}

export function Rows({ label, hint, items, onChange, placeholder, code, line, max, field, adds }: {
  label: string; hint?: string; items: string[]; onChange: (v: string[]) => void; placeholder: string; code?: boolean;
  /** one short line per item instead of a text box */ line?: boolean; max?: number;
  /** the data's name of the list, for going to it from the checker or a tip (`issueField`) */ field?: string;
  /** what the Add button adds, in words: "Add a step to comply" */ adds?: string;
}) {
  const refs = useRef<(HTMLInputElement | HTMLTextAreaElement | null)[]>([]);
  // the row Add (or a tip) just opened; a row Undo brought back is not removed by leaving it
  const opened = useRef<number | null>(null);
  const full = max !== undefined && items.length >= max;
  // as in every list of this kind: Enter adds the next item, Backspace in an empty one removes it
  // (code examples keep Enter for a new line)
  const keys = (i: number) => (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !code) {
      e.preventDefault();
      if (!full) onChange([...items.slice(0, i + 1), "", ...items.slice(i + 1)]);
    }
    if (e.key === "Backspace" && items[i] === "") {
      e.preventDefault();
      onChange(items.filter((_, j) => j !== i));
      if (i > 0) requestAnimationFrame(() => refs.current[i - 1]?.focus());
    }
  };
  // a row left empty is not kept (an Add, or a tip that opened one, then nothing typed): never "to fix"
  const leave = (i: number) => (e: React.FocusEvent<HTMLElement>) => {
    if (e.currentTarget.closest(".rows")?.contains(e.relatedTarget as Node | null)) return;
    const fresh = opened.current === i; opened.current = null;
    if (fresh && items[i] === "") onChange(items.filter((_, j) => j !== i));
  };
  return (
    <div className="field">
      <span className="field-label">{label}{hint && <>{" "}<em aria-hidden="true">{hint}</em></>}</span>
      <div className="rows">
        {items.map((v, i) => (
          <div className="row" key={i}>
            {line
              ? <input ref={(el) => { refs.current[i] = el; }} data-field={field} onBlur={leave(i)} className="mono" value={v} placeholder={placeholder} autoFocus={v === ""} aria-label={`${label} ${i + 1}`} maxLength={100}
                  onKeyDown={keys(i)} onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} />
              : <textarea ref={(el) => { refs.current[i] = el; }} data-field={field} onBlur={leave(i)} rows={code ? 3 : 1} className={code ? "mono" : ""} value={v} placeholder={placeholder} autoFocus={v === ""} aria-label={`${label} ${i + 1}`}
                  onKeyDown={keys(i)} onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} />}
            <button className="icon-btn" onClick={() => onChange(items.filter((_, j) => j !== i))} aria-label={`Remove ${label} ${i + 1}`}><X size={15} /></button>
          </div>
        ))}
        {!full && <button className="btn small ghost" data-field={field} data-adds="" onClick={() => { opened.current = items.length; onChange([...items, ""]); }}><Plus size={14} />{adds ?? "Add"}</button>}
      </div>
    </div>
  );
}

const REQUIREMENT_ID = /^[A-Z][A-Z0-9]*(-[A-Z0-9]+)+$/;

/**
 * The id of a requirement is typed freely and only taken over when the field is left or Enter is
 * pressed: on the way from SEC-LOG-07 to SEC-LOG-10 the text passes through ids that already exist.
 */
function IdField({ id, taken, onRename }: { id: string; taken: string[]; onRename: (id: string) => void }) {
  const [value, setValue] = useState(id);
  const [error, setError] = useState("");
  const errorId = useId();
  useEffect(() => { setValue(id); setError(""); }, [id]);
  // `leaving`: the field is left - an id that cannot be used is put back to the one it keeps, so
  // the field never shows an id the requirement does not have (the message says why)
  const commit = (leaving: boolean) => {
    const next = value.trim().toUpperCase();
    if (next === id) { setValue(id); return setError(""); }
    const refuse = (why: string) => { setError(why); if (leaving) setValue(id); };
    if (!next) return refuse(`Give the requirement an id, e.g. SEC-LOG-01. It keeps ${id}.`);
    if (!REQUIREMENT_ID.test(next) || next.length > 30) return refuse(`Write the id in capitals and digits in groups joined by dashes, e.g. SEC-LOG-07. “${next}” is not written so; the requirement keeps ${id}.`);
    if (taken.includes(next)) return refuse(`${next} is already the id of another requirement, so this one keeps ${id}.`);
    setError(""); onRename(next);
  };
  return (
    <label className="field">
      <span className="field-label">Id{" "}<em aria-hidden="true">cited by people and tools</em></span>
      <input data-field="id" value={value} maxLength={30} aria-invalid={!!error} aria-describedby={error ? errorId : undefined}
        onChange={(e) => { setValue(e.target.value.toUpperCase()); setError(""); }} onBlur={() => commit(true)}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(false); } }} />
      {error && <span className="field-error" role="alert" id={errorId}>{error}</span>}
    </label>
  );
}

/** The fields of one requirement on the editing screen, directly editable: the rule first, the rest folded with a line saying what is set. */
export function RequirementFields({ r, standard, processes, feedback, issues, onChange, onRename, onDelete, onMove, onAddAfter }: {
  r: Requirement; standard: Standard; processes: Process[]; feedback: Feedback[]; issues: Issue[];
  onChange: (patch: Partial<Requirement>) => void; onRename: (id: string) => void; onDelete: () => void;
  /** Puts it before another requirement, or (null) at the end. */
  onMove: (before: string | null) => void; onAddAfter: () => void;
}) {
  const index = standard.requirements.findIndex((x) => x.id === r.id);
  const review = r.review ?? { lookFor: [] };
  const setReview = (patch: Partial<NonNullable<Requirement["review"]>>) => onChange({ review: { ...review, ...patch } });
  // a folded group opens by itself when the checker has something to say about a field in it
  const flagged = new Set(issues.map((i) => i.path.match(/^requirements\[\d+\]\.([A-Za-z]+)/)?.[1]).filter(Boolean) as string[]);
  // and the field a tip of the skill workbench sent the person to
  const visited = visitedKey(useContext(Visiting), "requirements", index);
  if (visited) flagged.add(visited);
  const has = (...keys: string[]) => keys.some((k) => flagged.has(k));
  const good = r.examples?.good?.length ?? 0, bad = r.examples?.bad?.length ?? 0;
  const narrowed = !!(r.tiers?.length || r.languages?.length || r.environments?.length);
  const none = <span className="muted">Nothing yet</span>;
  return (
    <div className={`edit-fields-inner req-fields ${r.level}`}>
      <FieldsHead icon={<LevelMark level={r.level} title={LEVEL[r.level].hint} className="big" />}
        kicker={<><span className="who">{r.id}</span><span>Requirement {index + 1} of {standard.requirements.length}</span></>}
        title={r.title || "(no name yet)"}
        tools={<>
          <button className="btn small ghost" onClick={onAddAfter}><Plus size={14} />Add requirement after</button>
          <span className="spacer" />
          <span className="fields-move">
          {standard.requirements.length > 1 && (
            <select className="move-select" value="" aria-label="Move this requirement" title="Put this requirement somewhere else in the list"
              onChange={(e) => { const v = e.target.value; if (v) onMove(v === "__end" ? null : v); }}>
              <option value="">Move…</option>
              {standard.requirements.map((x, i) => (x.id === r.id || standard.requirements[i - 1]?.id === r.id ? null
                : <option key={x.id} value={x.id}>Before {x.id} {x.title}</option>))}
              {index !== standard.requirements.length - 1 && <option value="__end">To the end</option>}
            </select>
          )}
          <DeleteButton label="Delete requirement" disabled={standard.requirements.length === 1} onDelete={onDelete} />
          </span>
        </>} />
      <ItemIssues issues={issues} />
      <ItemFeedback feedback={feedback.filter((f) => f.itemId === r.id && !f.resolved)} target={standardTarget(standard)} noun="requirement" />
      <div className="step-core form">
        <div className="field">
          <span className="field-label">Level{" "}<em aria-hidden="true">{LEVEL[r.level].hint}</em></span>
          <div className="seg level-chips" role="group" aria-label="Level">
            {(Object.keys(LEVEL) as Level[]).map((l) => <button key={l} className={`seg-item lvl-${l} ${r.level === l ? "on" : ""}`} aria-pressed={r.level === l} title={LEVEL[l].hint} onClick={() => onChange({ level: l })}><LevelBars level={l} />{LEVEL[l].label}</button>)}
          </div>
        </div>
        <Field label="Short name" hint="A few words that name the rule"><input data-field="title" value={r.title} maxLength={80} onChange={(e) => onChange({ title: e.target.value })} onFocus={selectExample(EXAMPLE.newRequirement, EXAMPLE.firstRequirement)} /></Field>
        <Field label="The rule" hint="One or two sentences that can be checked"><textarea data-field="statement" rows={3} maxLength={600} value={r.statement} onChange={(e) => onChange({ statement: e.target.value })} onFocus={selectExample(EXAMPLE.statement)} /></Field>
        <Field label="Why" hint="The risk it removes"><textarea data-field="rationale" rows={2} maxLength={600} value={r.rationale ?? ""} onChange={(e) => onChange({ rationale: e.target.value })} onFocus={selectExample(EXAMPLE.rationale)} /></Field>
        <IdField id={r.id} taken={standard.requirements.filter((x) => x !== r).map((x) => x.id)} onRename={onRename} />
      </div>
      <EditSection title="How to comply">
        <Rows label="Steps to comply" field="guidance" adds="Add a step to comply" hint="One action per item" items={r.guidance ?? []} onChange={(guidance) => onChange({ guidance })} placeholder="e.g. Use the logging library's redaction list." />
        <Field label="Pattern that helps to comply">
          <select data-field="processId" value={r.processId ?? ""} onChange={(e) => onChange({ processId: e.target.value || undefined })}>
            <option value="">None</option>
            {processes.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
        </Field>
      </EditSection>
      <EditSection title="Good and bad examples" folded={!has("examples")}
        summary={good || bad ? `${good} good, ${bad} bad` : none}>
        <Rows label="Good examples" field="good" adds="Add a good example" items={r.examples?.good ?? []} onChange={(g) => onChange({ examples: { ...r.examples, good: g } })} placeholder="Code or text that complies" code />
        <Rows label="Bad examples" field="bad" adds="Add a bad example" items={r.examples?.bad ?? []} onChange={(b) => onChange({ examples: { ...r.examples, bad: b } })} placeholder="Code or text that breaks the rule" code />
      </EditSection>
      <EditSection title="How it is checked" folded={!has("verification")}
        summary={<>{METHOD[r.verification.method]}{r.verification.description ? ` · ${r.verification.description}` : ""}</>}>
        <div className="field">
          <span className="field-label">Checked</span>
          <div className="chips" role="group" aria-label="How it is checked">
            {(Object.keys(METHOD) as VerificationMethod[]).map((m) => (
              <button key={m} className={`chip ${r.verification.method === m ? "on" : ""}`} aria-pressed={r.verification.method === m} onClick={() => onChange({ verification: { ...r.verification, method: m } })}>{METHOD[m].replace("Checked ", "")}</button>
            ))}
          </div>
        </div>
        <Field label="By what"><input data-field="description" value={r.verification.description ?? ""} maxLength={300} placeholder="e.g. Secret scanner in the build pipeline" onChange={(e) => onChange({ verification: { ...r.verification, description: e.target.value } })} /></Field>
      </EditSection>
      <EditSection title="For reviewers" hint="Feeds the review agent that checks pull requests against this standard." folded={!has("review")}
        summary={review.lookFor.length
          ? `${review.lookFor.length} sign${review.lookFor.length === 1 ? "" : "s"} of a violation · ${review.paths?.length ? `only ${review.paths.length} kind${review.paths.length === 1 ? "" : "s"} of file` : "any file"} · ${review.severity ?? defaultSeverity(r.level)}`
          : <span className="muted">Not checked in pull requests</span>}>
        <Rows label="Signs of a violation in a pull request" field="lookFor" adds="Add a sign of a violation" hint="Say what a reviewer should look for in a change, or choose another way it is checked (“Checked automatically” or “Checked by a person”)." items={review.lookFor} onChange={(lookFor) => setReview({ lookFor })}
          placeholder="e.g. A variable named like password or token passed to a log call" />
        <Rows line max={10} label="Files" field="paths" adds="Add a file or folder" hint="One file or folder per row: * stands for any name, ** for any folders. Leave empty for all files" items={review.paths ?? []} onChange={(paths) => setReview({ paths })} placeholder="e.g. **/*.{ts,tsx}" />
        <Field label="Report as">
          <select value={review.severity ?? ""} onChange={(e) => setReview({ severity: (e.target.value || undefined) as Severity | undefined })}>
            <option value="">Default for the level ({defaultSeverity(r.level)})</option>
            <option value="blocker">Blocker</option><option value="warning">Warning</option><option value="info">Info</option>
          </select>
        </Field>
      </EditSection>
      <EditSection title="Applies only to" hint="Narrower than the standard. Leave as it is when the requirement applies wherever the standard does." folded={!has("tiers", "languages", "environments")}
        summary={narrowed ? <DimTags doc={r} compact /> : <span className="muted">Wherever the standard applies</span>}>
        <DimsEditor narrow value={r} onChange={onChange} />
      </EditSection>
    </div>
  );
}
