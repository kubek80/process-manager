import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Alert } from "./Alert";
import { ArrowLeft, ArrowRight, Boxes, Compass, PencilLine, Plus, Users } from "lucide-react";
import type { DocMeta, FeedbackByTarget, Membership, Process, Standard, TargetKind, Team } from "../types";
import { docCount, useCatalog } from "../lib/catalog";
import { KIND_ORDER, kindNoun, kindNouns } from "../lib/kinds";
import { focusSoon } from "../lib/focus";
import { belongsHeading, contactsOk, contactView, groupEntry, groupFilter, KIND_WORD, LIST_OF, partOf, tidyContacts } from "../lib/groups";
import { GROUP, hasMembers, type GroupKind } from "../lib/members";
import { canChangeDetails, canCreate, canManageMembers, editsAll, groupRank, newDocPlaces, ownsServiceButCannotChange } from "../lib/rights";
import { canDraft, canManage, useChangeBlocked, useMe, usePerms } from "../lib/session";
import { sortResults, type MetaByKind } from "../lib/sorting";
import { useListView } from "../lib/paging";
import { usePrinting } from "../lib/media";
import { search, type Filters } from "../lib/search";
import { href, loadMembers, putGroupDetails } from "../lib/store";
import { hasErrors, validateProcess, validateStandard } from "../lib/validate";
import { openCount } from "./Feedback";
import { DocCard } from "./DocCard";
import { ViewSwitch } from "./Lists";
import { ContactFields, type DetailsValue } from "./ContactFields";
import { ContactList, PartOf, RankMark } from "./GroupParts";
import { GroupMembers } from "./TeamMembers";
import { confirmDialog, Modal, notify, whileViewing } from "./ui";
import { servicesOfTeam, SERVICES_CHANGED_BY } from "../lib/services";
import { ServiceCard } from "./ServiceBox";
import "../group.css";
import "../services.css";

const ICON: Record<GroupKind, typeof Users> = { team: Users, platform: Boxes, practice: Compass };
/** How many of what belongs to it are shown before "Show all". */
const FIRST = 12;
/** With standards and patterns both, how many of each the first view shows. */
const FIRST_EACH = 6;

/**
 * The page of a team, a platform or a practice: what it is, how to reach it, who is behind it, and
 * the processes and standards that belong to it (for a team: what it owns), as the lists draw them.
 * Whoever may changes its details here, and an owner of a platform or practice its members.
 */
export function GroupPage({ kind, id, processes, standards, feedback, meta, onNew }: {
  kind: GroupKind; id: string; processes: Process[]; standards: Standard[];
  feedback?: FeedbackByTarget;
  meta?: MetaByKind;
  /** Opens the dialog for a new process or standard, placed on this platform or practice (or with this owning team). */
  onNew?: (noun: TargetKind, place: { platform?: string; practice?: string; owner?: string }) => void;
}) {
  const { catalog, reload } = useCatalog();
  const perms = usePerms();
  const blocked = useChangeBlocked(); // viewing as somebody else: their buttons show, unavailable
  const entry = groupEntry(catalog, kind, id)!;
  const Icon = ICON[kind];
  const rank = groupRank(perms, kind, id);
  const mayDetails = canChangeDetails(perms, kind, id);
  const [editing, setEditing] = useState(false);

  // who is behind it: everyone signed in may read it
  const [members, setMembers] = useState<Membership[] | null>(null);
  const [membersError, setMembersError] = useState("");
  const reloadMembers = useCallback(() => { loadMembers().then((m) => { setMembers(m); setMembersError(""); }, (e) => setMembersError(e.message)); }, []);
  useEffect(reloadMembers, [reloadMembers]);

  // a new process or standard starts here for whoever may draft here (a team: whoever may create at all)
  const mayNew = (noun: TargetKind) => kind === "team"
    ? canCreate(perms, noun)
    : editsAll(perms, noun) || newDocPlaces(perms, noun).some((x) => x.kind === kind && x.id === id);
  const place = kind === "team" ? { owner: id } : kind === "platform" ? { platform: id } : { practice: id };
  const news = onNew ? (["process", "standard"] as TargetKind[]).filter(mayNew) : [];
  // a team that performs services and looks after nothing leads with its services, each with the way to ask
  const services = kind === "team" ? servicesOfTeam(catalog, id) : [];
  const owns = useMemo(() => search({ processes, standards, catalog, filters: groupFilter(kind, id), drafts: true }).results.length > 0, [processes, standards, catalog, kind, id]);
  const servicesLead = services.length > 0 && !owns;
  // named in a sentence while they are few; many are one link to all of them on Services
  const serviceLinks = services.length > 3
    ? <a href={href({ page: "services", team: id })}>all {services.length} services of this team</a>
    : services.map((s, i) => <span key={s.id}>{i > 0 ? (i === services.length - 1 ? " and " : ", ") : ""}<a href={href({ page: "service", id: s.id })}>{s.name}</a></span>);
  const reachable = !contactView(entry).none || services.length > 0;

  // a team that performs many services shows the first few here, and the way to all of them on Services
  const SERVICES_SHOWN = 6;
  const allServices = href({ page: "services", team: id });
  const servicesSection = services.length > 0 && (
    <section className={`group-services ${servicesLead ? "leads" : ""}`.trim()} aria-labelledby="group-services">
      <div>
        <h2 id="group-services" className="group-h">Services this team performs</h2>
        <p className="group-count">{services.length} {services.length === 1 ? "service" : "services"}</p>
      </div>
      {/* the services' own cards, as on Services; who performs them is this page */}
      <ol className="cards svc-cards">
        {services.slice(0, SERVICES_SHOWN).map((s) => <ServiceCard key={s.id} service={s} heading="h3" />)}
      </ol>
      {services.length > SERVICES_SHOWN && <p className="group-more"><a href={allServices}>All {services.length} services of this team</a></p>}
      {ownsServiceButCannotChange(perms, id) && <p className="muted small svc-changed-by">{SERVICES_CHANGED_BY}</p>}
    </section>
  );
  const docsSection = (
    <GroupDocs filters={groupFilter(kind, id)} heading={belongsHeading(kind)} quiet={servicesLead} processes={processes} standards={standards} feedback={feedback} meta={meta}
      empty={kind === "team" ? "This team does not look after any pattern or standard yet." : `No pattern or standard belongs to this ${GROUP[kind].noun} yet.`}
      tools={news.map((noun) => (
        <button key={noun} type="button" className="btn small" {...whileViewing(blocked).props} onClick={() => onNew!(noun, place)}><Plus size={14} aria-hidden="true" />New {kindNoun(noun)}</button>
      ))} />
  );
  const reachSection = (
    <section className="group-reach" aria-labelledby="group-reach">
      <h2 id="group-reach" className="group-h">How to reach them</h2>
      <ContactList entry={entry} name={entry.name} empty={services.length
        ? <>Through its {services.length === 1 ? "service" : "services"}: {serviceLinks}.{mayDetails ? " Use Edit details to add other ways." : ""}</>
        : mayDetails ? "Nothing is known yet. Use Edit details to add how people reach them." : "Nothing is known yet about how to reach them."} />
      {/* with other ways known too, the services are named as a way as well */}
      {services.length > 0 && !contactView(entry).none && <p className="contact-services">Or through its {services.length === 1 ? "service" : "services"}: {serviceLinks}.</p>}
    </section>
  );
  const peopleSection = (
    <section className="group-people" aria-labelledby="group-people">
      <h2 id="group-people" className="group-h group-people-h">People</h2>
      <GroupMembers kind={kind} id={id} name={entry.name} saved manage heading="h3" members={members} membersError={membersError} onChanged={reloadMembers} reachAbove={reachable} />
      {hasMembers(kind) && (
        <GroupMembers kind={kind} id={id} name={entry.name} rank="member" saved manage={canManageMembers(perms, kind, id)} heading="h3"
          members={members} membersError={membersError} onChanged={reloadMembers} />
      )}
    </section>
  );
  return (
    <div className="page group-page" data-group={kind}>
      <a className="back" href={href({ page: "catalog", list: LIST_OF[kind], id })}><ArrowLeft size={16} aria-hidden="true" />Teams</a>
      <header className="group-head">
        <div className="group-kicker">
          <span className="group-kind"><Icon size={14} aria-hidden="true" />{KIND_WORD[kind]}</span>
          <RankMark rank={rank} />
        </div>
        <div className="group-title-row">
          <h1>{entry.name}</h1>
          {mayDetails && <button className="btn" {...whileViewing(blocked).props} onClick={() => setEditing(true)}><PencilLine size={15} aria-hidden="true" />Edit details</button>}
        </div>
        {/* a team's pillar, tribe and domain, as far as it is part of them; each leads to its page */}
        {kind === "team" && partOf(catalog, entry as Team).length > 0 && (
          <p className="group-part"><PartOf pieces={partOf(catalog, entry as Team)} /></p>
        )}
        {entry.description?.trim()
          ? <p className="lead group-lead">{entry.description}</p>
          : <p className="muted group-lead">No description yet.</p>}
      </header>

      {/* read and tabbed in the order it is seen: the wide left column first (what it looks after, or
          its services when they lead), then the right one; on a narrow screen the same order */}
      <div className="group-body">
        {/* the services have one place on every team's page: the wide column, first when the team looks after nothing */}
        <div className="group-main">{servicesLead ? <>{servicesSection}{docsSection}</> : <>{docsSection}{servicesSection}</>}</div>
        {reachSection}{peopleSection}
      </div>

      {editing && <DetailsDialog kind={kind} id={id} name={entry.name} saved={entry} onClose={() => setEditing(false)}
        onSaved={async () => { await reload().catch(() => {}); setEditing(false); notify.info(`The details of ${entry.name} are saved.`); }} />}
    </div>
  );
}

/**
 * What belongs to a group, as its page shows it: the same search and cards (or rows) as the lists,
 * the first 12 with "Show all", "Open in the search", and `tools` beside them. Drafts are only
 * those the server sent this person (the same data path as every list). Used by the page of a team,
 * platform or practice and by the page of a pillar, tribe or domain (what its teams own); `filters` null:
 * nothing can belong to it (a pillar, tribe or domain without teams).
 */
export function GroupDocs({ filters, heading, empty, tools, processes, standards, feedback, meta, quiet }: {
  filters: Filters | null; heading: string; empty: string; tools?: ReactNode[];
  /** Empty, it is one quiet line (a team whose services lead its page), not a section with its own heading. */
  quiet?: boolean;
  processes: Process[]; standards: Standard[]; feedback?: FeedbackByTarget; meta?: MetaByKind;
}) {
  const { catalog } = useCatalog();
  const perms = usePerms();
  const me = useMe();
  const [view, setView] = useListView(me.user?.email);
  const key = JSON.stringify(filters);
  const out = useMemo(() => (filters ? search({ processes, standards, catalog, filters, drafts: true }).results : []), [processes, standards, catalog, key]); // eslint-disable-line react-hooks/exhaustive-deps
  // standards first, then patterns (KIND_ORDER), each by the lists' usual order: one rule for the
  // page of a team, a platform, a practice, a pillar, a tribe, a domain and an architecture
  const sorted = useMemo(() => { const byName = sortResults(out, "", meta); return KIND_ORDER.flatMap((k) => byName.filter((r) => r.kind === k)); }, [out, meta]);
  const nP = sorted.filter((r) => r.kind === "process").length;
  const nS = sorted.length - nP;
  const printing = usePrinting();
  const kinds = KIND_ORDER.filter((k) => sorted.some((r) => r.kind === k));
  // "Show all" belongs to this entry of the history (history.state, beside the router's own mark):
  // Back to this page shows the opened list again, so its scroll and the link that had the keyboard come back
  const [allOf, setAllOfHere] = useState<Partial<Record<TargetKind, boolean>>>(() => ((typeof history !== "undefined" && (history.state as { shown?: Partial<Record<TargetKind, boolean>> } | null)?.shown) || {}));
  const setAllOf = (v: Partial<Record<TargetKind, boolean>>) => {
    setAllOfHere(v);
    try { history.replaceState({ ...(history.state ?? {}), shown: v }, ""); } catch { /* a browser that refuses keeps it on the page only */ }
  };
  const boxes = useRef<Partial<Record<TargetKind, HTMLDivElement | null>>>({});
  // Show all: the keyboard goes on to the first card it showed; Show fewer: it stays on the button,
  // which is brought into view where the shorter list now ends
  const toggle = (k: TargetKind, per: number) => {
    const opening = !allOf[k];
    setAllOf({ ...allOf, [k]: opening });
    focusSoon(() => {
      const box = boxes.current[k];
      if (opening) return box?.querySelectorAll<HTMLElement>(".cards > li")[per]?.querySelector<HTMLElement>("a[href]") ?? null;
      const b = box?.querySelector<HTMLElement>(".group-more") ?? null;
      b?.scrollIntoView({ block: "nearest" });
      return b;
    });
  };
  const ids = useMemo(() => ({ processIds: processes.map((p) => p.id), standardIds: standards.map((s) => s.id), catalog }), [processes, standards, catalog]);
  const usedBy = (pid: string) => processes.filter((p) => Array.isArray(p.steps) && p.steps.some((s) => s && s.subProcessId === pid)).length;
  const extra = tools ?? [];
  const card = (r: (typeof sorted)[number]) => {
    const edits = canDraft(perms, r.kind, r.doc);
    const broken = edits && hasErrors(r.kind === "process" ? validateProcess(r.doc, ids) : validateStandard(r.doc, ids));
    return (
      <DocCard key={`${r.kind}:${r.doc.id}`} kind={r.kind} doc={r.doc} rigour={r.rigour} rules={r.rules} view={view} level={3}
        openFeedback={openCount(feedback?.[r.kind]?.[r.doc.id] ?? [])} mayEdit={edits} manages={canManage(perms, r.kind, r.doc)} broken={broken}
        meta={metaOf(meta, r.kind, r.doc.id)} usedBy={r.kind === "process" ? usedBy(r.doc.id) : undefined} />
    );
  };
  if (quiet && sorted.length === 0) return (
    <section className="group-docs quiet" aria-label={heading}>
      <p className="muted">{empty}</p>
      {extra.length > 0 && <div className="group-docs-tools">{extra}</div>}
    </section>
  );
  return (
    <section className="group-docs" aria-labelledby="group-docs">
      <div className="group-docs-head">
        <div>
          <h2 id="group-docs" className="group-h">{heading}</h2>
          <p className="group-count" aria-live="polite">{sorted.length ? docCount(nP, nS) : "Nothing yet"}</p>
        </div>
        {(sorted.length > 0 || extra.length > 0) && (
          <div className="group-docs-tools">
            {sorted.length > 0 && <ViewSwitch view={view} onView={setView} />}
            {sorted.length > 0 && filters && <a className="btn small" href={href({ page: "search", ...filters })}>Open in the search<ArrowRight size={14} aria-hidden="true" /></a>}
            {extra}
          </div>
        )}
      </div>
      {sorted.length === 0 ? (
        <p className="muted group-empty">{empty}</p>
      ) : (
        <>
          {/* standards first, then patterns: with both, a few of each in the first view, each kind
              with its own Show all, so that neither is hidden behind the other */}
          {kinds.map((k) => {
            const list = sorted.filter((r) => r.kind === k);
            const per = kinds.length > 1 ? FIRST_EACH : FIRST;
            const open = allOf[k] || printing;
            return (
              <div key={k} className="group-docs-kind" ref={(el) => { boxes.current[k] = el; }}>
                <ol className={`cards ${view === "rows" ? "rows" : ""}`.trim()} aria-label={kinds.length > 1 ? `${list.length} ${list.length === 1 ? kindNoun(k) : kindNouns(k)}` : undefined}>
                  {(open ? list : list.slice(0, per)).map(card)}
                </ol>
                {list.length > per && (
                  <button type="button" className="btn small group-more" aria-expanded={!!allOf[k]} onClick={() => toggle(k, per)}>
                    {allOf[k] ? "Show fewer" : `Show all ${list.length} ${kinds.length > 1 ? kindNouns(k) : ""}`.trim()}
                  </button>
                )}
              </div>
            );
          })}
        </>
      )}
    </section>
  );
}

const metaOf = (meta: MetaByKind | undefined, kind: TargetKind, id: string): DocMeta | undefined => meta?.[kind]?.[id];

/** The text fields as they are compared and saved: without spaces around, empty ones left out. */
const tidyDetails = (v: DetailsValue): DetailsValue => ({
  description: v.description?.trim() ?? "", contact: v.contact?.trim() ?? "", contacts: tidyContacts(v.contacts),
});
const same = (a: DetailsValue, b: DetailsValue) => JSON.stringify(tidyDetails(a)) === JSON.stringify(tidyDetails(b));

/**
 * The description and the contact details of one group, changed by whoever may: Save sends only
 * these fields; a refusal shows the server's sentence at the top.
 */
function DetailsDialog({ kind, id, name, saved, onClose, onSaved }: {
  kind: GroupKind; id: string; name: string; saved: DetailsValue;
  onClose: () => void; onSaved: () => Promise<void>;
}) {
  const start: DetailsValue = { description: saved.description ?? "", contact: saved.contact ?? "", contacts: { ...saved.contacts } };
  const [value, setValue] = useState<DetailsValue>(start);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState("");
  const dirty = !same(value, start);
  const ok = contactsOk(value.contacts);
  const close = async () => {
    if (dirty && !(await confirmDialog({ title: "Discard your changes?", body: `Your changes to the details of ${name} are not saved.`, confirmLabel: "Discard", cancelLabel: "Keep editing", danger: true }))) return;
    onClose();
  };
  const save = async () => {
    setTried(true);
    if (!ok) {
      // the first field to fix is brought into view and focused (the message at the top may be scrolled away)
      setTimeout(() => document.querySelector<HTMLElement>(".contact-fields [aria-invalid='true']")?.focus(), 0);
      return;
    }
    if (busy) return;
    if (!dirty) { onClose(); return; }
    setBusy(true); setRefused("");
    const t = tidyDetails(value);
    try {
      await putGroupDetails(kind, id, { description: t.description, contact: t.contact, contacts: t.contacts ?? null });
      await onSaved();
    } catch (e) {
      setRefused(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };
  return (
    <Modal title={`Details of ${name}`} subtitle="What readers see on this page: what it is and how to reach them. Leave out what does not apply." onClose={close} wide
      footer={<><span className="spacer" /><button className="btn" onClick={close}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>Save</button></>}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {refused && <Alert tone="problem" role="alert">{refused}</Alert>}
        {tried && !ok && <Alert tone="problem" role="alert">Fix the marked fields first.</Alert>}
        <ContactFields kind={kind} value={value} onChange={setValue} showAll={tried} idPrefix={`details-${kind}`} />
      </form>
    </Modal>
  );
}
