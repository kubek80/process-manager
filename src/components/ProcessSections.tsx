import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import type { Issue, Process, Standard } from "../types";
import { EXAMPLE, slugify, uniqueId } from "../lib/edit";
import { RIGOUR_LABEL } from "../lib/search";
import { useCatalog } from "../lib/catalog";
import { Field } from "./ui";
import { ResourceEditor } from "./Resources";
import { BelongsEditor, DimsEditor, DimTags, PathsEditor, PatternsEditor, ReviewEditor, TeamOptions } from "./Governance";
import { patternLabel } from "../lib/patterns";
import { canManageLists } from "../lib/rights";
import { usePerms } from "../lib/session";
import { PathMarks } from "./marks";
import { EditSection } from "./EditFrame";

/**
 * The sections of a process on the editing screen, other than its steps: what used to be the
 * "Details" dialog, one section at a time, chosen in the outline.
 */
type Set = (patch: Partial<Process>) => void;

/** The first part of each path the checker complains about: "category", "tiers", "review"… */
const flaggedKeys = (issues: Issue[]) => new Set(issues.map((i) => i.path.match(/^([A-Za-z]+)/)?.[1]).filter(Boolean) as string[]);

/**
 * The parts of About that a process and a standard share: what it belongs to, where it applies,
 * the review rhythm. Folded, each says in a line what is set; each opens by itself when the
 * checker has a problem in it.
 */
export function GovernedSections<T extends Process | Standard>({ kind, doc, saved, others, set, issues }: {
  kind: "process" | "standard"; doc: T; saved: T; others: { id: string; title: string }[]; set: (patch: Partial<T>) => void; issues: Issue[];
}) {
  const { catalog } = useCatalog();
  const perms = usePerms();
  const flagged = flaggedKeys(issues);
  const has = (...keys: string[]) => keys.some((k) => flagged.has(k));
  const nameIn = (list: { id: string; name: string }[], id?: string) => (id ? list.find((x) => x.id === id)?.name ?? id : "");
  const belongs = [
    nameIn(catalog.categories, doc.category), nameIn(catalog.platforms, doc.platform), nameIn(catalog.practices, doc.practice),
    kind === "process" && (doc as Process).rigour ? RIGOUR_LABEL[(doc as Process).rigour!] : "",
  ].filter(Boolean);
  const none = (text: string) => <span className="muted">{text}</span>;
  return (
    <>
      <EditSection title="What it belongs to" hint="How readers find it, and who besides the editors may change it." folded={!has("category", "platform", "practice", "rigour")}
        summary={belongs.length ? belongs.join(" · ") : none("Nothing chosen yet")}>
        <BelongsEditor kind={kind} doc={doc} saved={saved} onChange={set as (p: Partial<Process | Standard>) => void} />
      </EditSection>
      <EditSection title="Which path it is for" hint="Choose a path only when this is meant only for that kind of work, such as setting up something new, or when it is itself the ready-made way. Something everyone follows names none: nothing selected means it applies whatever the path." folded={!has("paths")}
        summary={doc.paths?.length ? <PathMarks ids={doc.paths} catalog={catalog} named /> : none("Any path")}>
        <PathsEditor value={doc.paths} onChange={(paths) => set({ paths } as Partial<T>)} />
      </EditSection>
      {/* a tag, not a limit; with no patterns listed only whoever may add them is told where */}
      {((catalog.patterns ?? []).length > 0 || (doc.patterns ?? []).length > 0 || canManageLists(perms)) && (
        <EditSection title="Architectures" hint="Tag it with the ways of building systems it is about, such as event-driven or microservices, so that people who build that way find it. A tag hides nothing from anybody: most are tagged with none." folded={!has("patterns")}
          summary={doc.patterns?.length ? patternLabel(catalog, doc.patterns) : none("Not tagged")}>
          <PatternsEditor value={doc.patterns} onChange={(patterns) => set({ patterns } as Partial<T>)} />
        </EditSection>
      )}
      {kind === "process" && <WhereSection kind={kind} doc={doc} set={set} issues={issues} />}
      <EditSection title="Review" folded={!has("review", "replacedBy")}
        summary={doc.review?.intervalMonths
          ? <>Every {doc.review.intervalMonths} months{doc.review.lastReviewedAt ? ` · last reviewed ${doc.review.lastReviewedAt}` : ""}</>
          : <span className="fold-warn">Never reviewed (not recommended)</span>}>
        <ReviewEditor doc={doc} others={others} onChange={set as (p: Partial<Process | Standard>) => void} />
      </EditSection>
    </>
  );
}

/** Where it applies (tiers, environments, languages) and its tags, folded with a line saying what is set. */
export function WhereSection<T extends Process | Standard>({ kind, doc, set, issues, open }: { kind: "process" | "standard"; doc: T; set: (patch: Partial<T>) => void; issues: Issue[]; open?: boolean }) {
  const flagged = flaggedKeys(issues);
  const where = !!(doc.tiers?.length || doc.languages?.length || doc.environments?.length);
  const tags = (doc.tags ?? []).filter(Boolean);
  return (
    <EditSection title="Where it applies" hint={kind === "process" ? "Nothing selected means everywhere. Readers who describe their application only see what applies to it." : "Nothing selected means everywhere. A requirement can narrow this further."}
      folded={open ? undefined : !["tiers", "languages", "environments", "tags"].some((k) => flagged.has(k))}
      summary={<>{where ? <DimTags doc={doc} compact /> : <span className="muted">Everywhere</span>}{tags.length > 0 && <span className="fold-tags"> · {tags.length} tag{tags.length === 1 ? "" : "s"}</span>}</>}>
      <DimsEditor value={doc} onChange={set as (p: Partial<Process | Standard>) => void} />
      <Field label="Tags" hint="Words readers might search for, separated by commas">
        <input value={(doc.tags ?? []).join(", ")} onChange={(e) => set({ tags: e.target.value.split(",").map((t) => t.trimStart().slice(0, 30)).slice(0, 12) } as Partial<T>)} />
      </Field>
    </EditSection>
  );
}

/** Name, summary, owner and lead time; then what it belongs to, where it applies and the review rhythm, folded. */
export function ProcessAbout({ process, saved, all, set, issues }: { process: Process; saved: Process; all: Process[]; set: Set; issues: Issue[] }) {
  const { catalog } = useCatalog();
  return (
    <>
      <EditSection title="Name and summary">
        <Field label="Name" hint="Start with a verb: “Request a GCP project”"><input data-field="title" value={process.title} maxLength={80} onChange={(e) => set({ title: e.target.value })} /></Field>
        <Field label="Summary" hint="What the reader has at the end, in a sentence or two. An AI assistant reads it first to decide when the skill fits the work."><textarea rows={3} maxLength={400} value={process.summary} data-field="summary" onChange={(e) => set({ summary: e.target.value })}
          onFocus={(e) => { if (process.summary === EXAMPLE.processSummary) e.target.select(); }} /></Field>
        <div className="grid2">
          <Field label="Owning team" hint="Reviews it and answers feedback">
            <select data-field="owner" value={process.owner ?? ""} onChange={(e) => set({ owner: e.target.value || undefined })}>
              <option value="">Not set</option>
              <TeamOptions />
              {process.owner && !catalog.teams.some((t) => t.id === process.owner) && <option value={process.owner}>{process.owner} (not in the list)</option>}
            </select>
          </Field>
          <Field label="Typical lead time" hint="From the first step to the result"><input data-field="estimatedDuration" value={process.estimatedDuration ?? ""} maxLength={40} placeholder="e.g. 3-5 working days" onChange={(e) => set({ estimatedDuration: e.target.value })} /></Field>
        </div>
      </EditSection>
      <GovernedSections kind="process" doc={process} saved={saved} others={all} set={set} issues={issues} />
    </>
  );
}

/** What must be in place before step 1. Enter adds the next one, Backspace in an empty one removes it. */
export function ProcessBefore({ process, all, set }: { process: Process; all: Process[]; set: Set }) {
  const pre = process.prerequisites;
  const refs = useRef<(HTMLTextAreaElement | null)[]>([]);
  return (
    <EditSection title="Before you start" hint="What the reader must have before step 1, such as an approved cost centre. Readers tick each one off.">
      {pre.length === 0 && <p className="empty-hint">Nothing is needed yet. Add what a reader must have in place, so nobody gets stuck halfway.</p>}
      <div className="rows">
        {pre.map((q, i) => {
          const upd = (patch: Partial<typeof q>) => set({ prerequisites: pre.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
          return (
            <div className="prereq-edit" key={i}>
              <div className="row">
                <span className="row-n">{i + 1}</span>
                <textarea rows={1} className="grow" ref={(el) => { refs.current[i] = el; }} value={q.title} maxLength={120} placeholder="e.g. Approved cost centre" aria-label={`Prerequisite ${i + 1}`} data-field="prerequisite-title" autoFocus={q.title === ""}
                  onChange={(e) => upd({ title: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") { e.preventDefault(); set({ prerequisites: [...pre.slice(0, i + 1), { title: "" }, ...pre.slice(i + 1)] }); }
                    if (e.key === "Backspace" && q.title === "" && !q.description && !q.processId && !q.url) {
                      e.preventDefault(); set({ prerequisites: pre.filter((_, j) => j !== i) });
                      if (i > 0) requestAnimationFrame(() => refs.current[i - 1]?.focus());
                    }
                  }} />
                <button className="icon-btn" onClick={() => set({ prerequisites: pre.filter((_, j) => j !== i) })} aria-label={`Remove prerequisite ${i + 1}`}><X size={15} /></button>
              </div>
              {/* each box has its name as a visible label (its name is its label) and its own data-field, so a tip finds it */}
              <label className="row indent prereq-field">
                <span className="prereq-label">About prerequisite {i + 1}</span>
                <textarea rows={1} className="grow" data-field="prerequisite-description" aria-label={`About prerequisite ${i + 1}`} value={q.description ?? ""} maxLength={400} placeholder="Why it is needed, how to check" onChange={(e) => upd({ description: e.target.value })} />
              </label>
              <label className="row indent prereq-field">
                <span className="prereq-label">Pattern that provides prerequisite {i + 1}</span>
                <select data-field="prerequisite-process" aria-label={`Pattern that provides prerequisite ${i + 1}`} value={q.processId ?? ""} onChange={(e) => upd({ processId: e.target.value || undefined })}>
                  <option value="">No pattern for this</option>
                  {all.filter((p) => p.id !== process.id).map((p) => <option key={p.id} value={p.id}>Get it via: {p.title}</option>)}
                </select>
              </label>
              {/* where to get it or read more, when no pattern provides it: readers get "More information", an assistant the link */}
              <label className="row indent prereq-field">
                <span className="prereq-label">Link for prerequisite {i + 1}</span>
                <input type="url" className="grow" data-field="prerequisite-url" aria-label={`Link for prerequisite ${i + 1}`} value={q.url ?? ""} placeholder="https://… where to get it"
                  onChange={(e) => upd({ url: e.target.value.trim() || undefined })} />
              </label>
            </div>
          );
        })}
        <button className="btn small ghost" onClick={() => set({ prerequisites: [...pre, { title: "" }] })}><Plus size={14} />Add prerequisite</button>
      </div>
    </EditSection>
  );
}

/**
 * Who takes part: each one is a lane on the map. The name has the row; moving is by the arrows,
 * removing is on the second line, quieter. A new participant's name is selected, ready to type.
 */
export function ProcessPeople({ process, set }: { process: Process; set: Set }) {
  const { catalog } = useCatalog();
  const actors = process.actors;
  const freeTeams = catalog.teams.filter((t) => !actors.some((a) => a.teamId === t.id || a.id === t.id));
  const used = (id: string) => process.steps.filter((s) => s.actor === id).length;
  const [fresh, setFresh] = useState<string | null>(null);
  const swap = (i: number, j: number) => {
    const a = [...actors];
    [a[i], a[j]] = [a[j], a[i]];
    set({ actors: a });
  };
  return (
    <EditSection title="Who takes part" hint="Each one is a lane on the map. The first is always the reader. A lane that still has steps cannot be removed: give its steps to someone else first.">
      <div className="rows people-rows">
        {actors.map((a, i) => (
          <div className="actor-edit" key={a.id}>
            <div className="row">
              <span className="row-n">{i + 1}</span>
              <input className="actor-name" value={a.name} maxLength={40} placeholder="Team or role" aria-label={`Name of participant ${i + 1}`} autoFocus={a.id === fresh}
                onFocus={(e) => { if (a.id === fresh) { e.target.select(); setFresh(null); } }}
                onChange={(e) => set({ actors: actors.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
            </div>
            <div className="row indent">
              <textarea rows={1} className="grow" value={a.description ?? ""} maxLength={200} placeholder={i === 0 ? "The person following this pattern" : "How to reach them"} aria-label={`About participant ${i + 1}`}
                onChange={(e) => set({ actors: actors.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)) })} />
            </div>
            {i > 0 && (
              <div className="actor-foot">
                {/* why Remove is unavailable, in view rather than only in a title */}
                <span className="muted small" id={`actor-${i}-use`}>{used(a.id) ? `${used(a.id)} step${used(a.id) === 1 ? "" : "s"}: give ${used(a.id) === 1 ? "it" : "them"} to someone else to remove this participant` : "No steps yet"}</span>
                <span className="actor-tools">
                  <button className="icon-btn" disabled={i < 2} onClick={() => swap(i, i - 1)} aria-label={`Move participant ${i + 1} up`} title="Move up (a lane higher on the map)"><ArrowUp size={15} /></button>
                  <button className="icon-btn" disabled={i === actors.length - 1} onClick={() => swap(i, i + 1)} aria-label={`Move participant ${i + 1} down`} title="Move down (a lane lower on the map)"><ArrowDown size={15} /></button>
                  <button className="btn small ghost quiet-danger" disabled={used(a.id) > 0} aria-describedby={used(a.id) ? `actor-${i}-use` : undefined} aria-label={`Remove participant ${i + 1}`}
                    onClick={() => set({ actors: actors.filter((_, j) => j !== i) })}><X size={14} />Remove</button>
                </span>
              </div>
            )}
          </div>
        ))}
        <select className="add-select" value="" aria-label="Add a participant" onChange={(e) => {
          const v = e.target.value;
          if (!v) return;
          const taken = actors.map((a) => a.id);
          if (v === "__custom") {
            const name = `Participant ${actors.length + 1}`;
            const id = uniqueId(slugify(name), taken);
            setFresh(id);
            return set({ actors: [...actors, { id, name }] });
          }
          const team = catalog.teams.find((t) => t.id === v)!;
          set({ actors: [...actors, { id: uniqueId(team.id, taken), name: team.name, description: team.contact, teamId: team.id }] });
        }}>
          <option value="">＋ Add participant…</option>
          {freeTeams.length > 0 && <optgroup label="Teams">{freeTeams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>}
          <option value="__custom">Someone else (role, person or system)</option>
        </select>
      </div>
    </EditSection>
  );
}

/** Skills and links that make the whole process faster. */
export function ProcessLinks({ process, set }: { process: Process; set: Set }) {
  return (
    <EditSection title="Links and resources" hint="Ways to do it faster or in self-service, such as a skill or a form. Readers see them under “Before you start”.">
      {!process.resources?.length && <p className="empty-hint">No links yet. A self-service skill or the form readers fill in saves them searching.</p>}
      <ResourceEditor list={process.resources ?? []} onChange={(resources) => set({ resources })} />
    </EditSection>
  );
}

/** The standards following this process helps to meet. */
export function ProcessStandards({ process, standards, set }: { process: Process; standards: Standard[]; set: Set }) {
  return (
    <EditSection title="Standards it helps to meet" hint="Shown on the pattern and on each standard, so readers of a standard find the way to comply.">
      <div className="chips" role="group" aria-label="Standards it helps to meet">
        {standards.map((s) => {
          const on = process.standards?.includes(s.id) ?? false;
          return <button key={s.id} className={`chip ${on ? "on" : ""}`} aria-pressed={on} onClick={() => set({ standards: standards.map((x) => x.id).filter((id) => (id === s.id ? !on : process.standards?.includes(id))) })}>{s.title}</button>;
        })}
        {standards.length === 0 && <span className="muted small">There are no standards yet.</span>}
      </div>
    </EditSection>
  );
}
