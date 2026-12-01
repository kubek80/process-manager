import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, Archive, CalendarCheck, ChartColumn, CodeXml, Flag, KeyRound, List, Palette, Search, Server, ShieldCheck, Sparkles, Users, Workflow, Wrench, ConciergeBell } from "lucide-react";
import type { AuditEntry, FeedbackByTarget, Process, Skill, Standard, TargetKind } from "../types";
import { teamName, useCatalog } from "../lib/catalog";
import { reviewOf, statusOf } from "../lib/lifecycle";
import { usePerms } from "../lib/session";
import { go, href, loadAudit, loadMembers, loadSkills, loadUsers, loadSystem, placeOfView, type AdminSection, type CatalogList, type ListPlace, type MetaById, type SystemInfo } from "../lib/store";
import { KindTag } from "./marks";
import { describeEntry, detailParts, type Names } from "../lib/activity";
import { reviewsDue } from "../lib/responsibilities";
import { CatalogPage, PLACE_HEAD } from "./CatalogPage";
import { UsersSection } from "./UsersSection";
import { openCount } from "./Feedback";
import { SKILL_KIND, SkillPanel } from "./SkillPanel";
import { StatisticsSection } from "./StatisticsPage";
import { ThemeSection } from "./ThemeSection";
import { LoadError, Loading, useScrollFade } from "./ui";
import { Alert } from "./Alert";
import { onDemand } from "./OnDemand";
import { compareNames } from "../lib/order";

/** A skill's title as a row of Admin › Skills says it: without the kind the row already names. */
export const rowTitle = (title: string) => title.replace(/^(Pattern|Standard): /, "");
import { formatDate, formatDateTime } from "../lib/dates";
import { kindNoun } from "../lib/kinds";
import { withdrawnCount, withdrawnWords } from "../lib/skillTips";
import { announce } from "../lib/announce";

export { ROLES } from "../lib/users";

// the code map and its categories are loaded only when the section is opened
const CodeMapPage = onDemand(() => import("./CodeMapPage").then((m) => ({ default: m.CodeMapPage })), "The code map", { pick: "CodeMapPage" });

const SECTIONS: { id: AdminSection; label: string; icon: typeof List; admin?: boolean; hint: string }[] = [
  { id: "access", label: "Access", icon: KeyRound, admin: true, hint: "Who may do what" },
  // the lists: three entries, Teams, Tools and Services (`PLACE_HEAD`), on one page with one draft
  { id: "lists", label: "Lists", icon: List, hint: "" },
  { id: "skills", label: "Skills", icon: Sparkles, hint: "Generated skills and review agents" },
  { id: "health", label: "Health", icon: CalendarCheck, hint: "Reviews due and open feedback" },
  { id: "activity", label: "Activity", icon: Activity, admin: true, hint: "Who changed what" },
  { id: "statistics", label: "Statistics", icon: ChartColumn, admin: true, hint: "How much each pattern and standard is used" },
  { id: "theming", label: "Theming", icon: Palette, admin: true, hint: "The name, logo and colours everyone sees" },
  { id: "system", label: "System", icon: Server, admin: true, hint: "How this installation is set up" },
  { id: "code", label: "Code map", icon: CodeXml, admin: true, hint: "How the portal is built, for whoever reviews its code" },
];

function SkillsSection({ id, q: qAt, kindAt, sortAt, processes, standards }: { id?: string; q?: string; kindAt?: Skill["kind"]; sortAt?: "updated"; processes: Process[]; standards: Standard[] }) {
  const [skills, setSkills] = useState<Skill[] | null>(null);
  // the search and the kind are in the address, replaced in place as the lists do (a link shows the same)
  const [q, setText] = useState(qAt ?? "");
  useEffect(() => { if ((qAt ?? "") !== q.trim() && (qAt ?? "") !== q) setText(qAt ?? ""); }, [qAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const kind: "all" | Skill["kind"] = kindAt ?? "all";
  const open = id ?? null;
  const at = (to: { id?: string | null; q?: string; kind?: "all" | Skill["kind"]; sort?: "name" | "updated" }) => {
    const nq = to.q ?? q, nk = to.kind ?? kind, nid = to.id === undefined ? open : to.id, ns = to.sort ?? (sortAt ?? "name");
    go({ page: "admin", section: "skills", ...(nid ? { id: nid } : {}), ...(nq.trim() ? { q: nq } : {}), ...(nk !== "all" ? { skillKind: nk } : {}), ...(ns === "updated" ? { skillSort: "updated" as const } : {}) }, { replace: true });
  };
  const setQ = (v: string) => { setText(v); at({ q: v }); };
  const setKind = (k: "all" | Skill["kind"]) => at({ kind: k });
  // the skill shown is in the address (#/admin/skills/<id>); choosing one replaces it in place
  const setOpen = (to: string) => at({ id: to });
  const [error, setError] = useState("");
  const reload = useCallback(() => { setError(""); loadSkills().then(setSkills, (e) => setError(e.message)); }, []);
  useEffect(reload, [reload]);
  // ordered by what the row says: the title without "Pattern: " or "Standard: ", which the row's own
  // "from the pattern" already says (a review agent keeps its "Review: ", which tells it from the skill)
  const matching = (skills ?? []).filter((s) => `${s.title} ${s.id}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => (sortAt === "updated" ? b.updatedAt.localeCompare(a.updatedAt) : 0) || compareNames(rowTitle(a.title), rowTitle(b.title)) || a.id.localeCompare(b.id));
  const shown = matching.filter((s) => kind === "all" || s.kind === kind);
  // the skill in the address stays open while the search filters the list (the list says so);
  // with none in the address, the first shown is opened and put there, so that a link shows it
  // an address that names no skill the person can see opens nothing in its place: the list, and one
  // sentence (the same words whether it never existed, was removed or is a draft's)
  const unknown = !!open && !!skills && !skills.some((s) => s.id === open);
  const current = open ? skills?.find((s) => s.id === open) : shown[0];
  useEffect(() => { if (!open && current) setOpen(current.id); }, [open, current?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const outside = !!current && !shown.includes(current);
  const docOf = (s: Skill) => (s.sourceKind === "process" ? processes : standards).find((d: Process | Standard) => d.id === s.sourceId);
  // after a search or another kind: the count and, when it is so, that the one shown is not among them, said once a pause
  const heard = skills ? `${shown.length} ${shown.length === 1 ? "skill" : "skills"} shown.${outside ? ` “${current!.title}”, the one shown, is not among them.` : ""}` : "";
  const firstHeard = useRef(true);
  useEffect(() => {
    if (!heard) return;
    if (firstHeard.current) { firstHeard.current = false; return; }
    const t = setTimeout(() => announce(heard), 500);
    return () => clearTimeout(t);
  }, [heard]);

  return (
    <div className="admin-section">
      <p className="lead small">A skill tells an AI coding assistant how to do the work; a review agent tells it what to check in a pull request. Both are made from a pattern or a standard, again each time it is published.</p>
      {error && <LoadError what="The skills could not be loaded." error={error} onRetry={reload} />}
      {!skills && !error && <Loading />}
      {skills && <div className="cat-split skills-split">
        <section className="cat-list">
          <div className="cat-list-bar">
            <div className="search"><Search size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search skills" aria-label="Search skills" /></div>
          </div>
          {/* what changed lately: the order is in the address too */}
          <label className="skill-order small">Order{" "}
            <select value={sortAt ?? "name"} onChange={(e) => at({ sort: e.target.value as "name" | "updated" })}>
              <option value="name">By name</option>
              <option value="updated">Last change first</option>
            </select>
          </label>
          <div className="seg skill-kinds" role="group" aria-label="Kind">
            {(["all", "skill", "review-agent"] as const).map((k) => (
              <button key={k} className={`seg-item ${kind === k ? "on" : ""}`} aria-pressed={kind === k} onClick={() => setKind(k)}>
                {k === "all" ? "All" : SKILL_KIND[k].label + "s"}<span className="seg-n">{matching.filter((s) => k === "all" || s.kind === k).length}</span>
              </button>
            ))}
          </div>
          {/* directly under the counts, where the eye is, also when nothing matches */}
          {outside && <p className="muted small skill-not-listed">“{current.title}”, the one shown, is not among {q.trim() ? `the results for “${q.trim()}”` : "the skills of this kind"}.</p>}
          <ul>
            {shown.map((s) => {
              const K = SKILL_KIND[s.kind];
              return (
                <li key={s.id}>
                  <button className={`cat-item ${current?.id === s.id ? "on" : ""} ${s.active ? "" : "withdrawn"}`} onClick={() => setOpen(s.id)}
                    aria-current={current?.id === s.id ? "true" : undefined} aria-label={`${rowTitle(s.title)}, ${s.kind === "review-agent" ? "review agent" : "skill"} from the ${kindNoun(s.sourceKind)}${s.active ? "" : ", withdrawn"}, version ${s.version}`}>
                    <span className={`skill-icon small ${s.kind}`}><K.icon size={15} /></span>
                    <span className="cat-item-text"><strong>{rowTitle(s.title)}</strong>{s.active ? <em>{`from the ${kindNoun(s.sourceKind)} · ${formatDate(s.updatedAt)}`}</em> : <em className="cat-withdrawn"><Archive size={12} aria-hidden="true" />withdrawn</em>}</span>
                    <span className="cat-uses" title="Version">v{s.version}</span>
                  </button>
                </li>
              );
            })}
            {shown.length === 0 && <li className="cat-empty">{skills.length ? "No skill matches." : "No skills yet."}</li>}
          </ul>
          {/* the counts above include the withdrawn ones; said, so that the numbers add up */}
          {matching.some((s) => !s.active) && <p className="muted small skill-withdrawn-count">{withdrawnCount(matching.filter((s) => !s.active).length)}</p>}
        </section>
        <section className="cat-detail">
          {current ? <>
            <SkillPanel key={current.id} id={current.id} onChanged={reload} withdrawn={current.active ? undefined : withdrawnWords(current.sourceKind, docOf(current))} />
            <a className="btn small ghost source-link" href={href(current.sourceKind === "process" ? { page: "process", id: current.sourceId, tab: "flow" } : { page: "standard", id: current.sourceId, tab: "doc" })}>
              {current.sourceKind === "process" ? <Workflow size={14} /> : <ShieldCheck size={14} />}Open the {kindNoun(current.sourceKind)} it comes from
            </a>
          </> : unknown ? <Alert tone="info" className="skill-unknown" title="That skill does not exist, or you may not see it.">Choose one from the list.</Alert>
            : <p className="muted cat-empty">{skills.length ? "No skill matches your search." : "Nothing generated yet. Skills appear when a pattern or standard is active."}</p>}
        </section>
      </div>}
    </div>
  );
}

function HealthSection({ processes, standards, feedback, meta }: { processes: Process[]; standards: Standard[]; feedback: FeedbackByTarget; meta?: Partial<Record<TargetKind, MetaById>> }) {
  const { catalog } = useCatalog();
  const rows = [
    ...processes.map((p) => ({ kind: "process" as const, doc: p, open: openCount(feedback.process[p.id]) })),
    ...standards.map((s) => ({ kind: "standard" as const, doc: s, open: openCount(feedback.standard[s.id]) })),
  ].map((r) => ({ ...r, review: reviewOf(r.doc, meta?.[r.kind]?.[r.doc.id]), status: statusOf(r.doc) }));
  const due = rows.filter((r) => r.review.state === "overdue" || r.review.state === "soon").sort((a, b) => (a.review.days ?? -9999) - (b.review.days ?? -9999));
  const flagged = rows.filter((r) => r.open > 0).sort((a, b) => b.open - a.open);
  const drafts = rows.filter((r) => r.status === "draft");
  const unowned = rows.filter((r) => r.status === "active" && (!r.doc.owner || !r.doc.review));
  const tile = reviewsDue(due.filter((r) => r.review.state === "overdue").length, due.filter((r) => r.review.state === "soon").length);
  const link = (r: (typeof rows)[number]) => () => go(r.kind === "process" ? { page: "process", id: r.doc.id, tab: "flow" } : { page: "standard", id: r.doc.id, tab: "doc" });
  const Row = ({ r, right }: { r: (typeof rows)[number]; right: React.ReactNode }) => (
    <li><button onClick={link(r)}>
      <KindTag kind={r.kind} />
      <span className="person"><strong>{r.doc.title}</strong><em>{r.doc.owner ? teamName(catalog, r.doc.owner) : "No owner"}</em></span>{right}
    </button></li>
  );
  return (
    <div className="admin-section">
      <div className="stat-row">
        <div className={`stat ${tile.tone}`}><strong>{tile.count}</strong><span>{tile.label}</span>{tile.split && <span className="stat-split">{tile.split}</span>}</div>
        <div className={`stat ${flagged.length ? "warn" : "good"}`}><strong>{flagged.reduce((n, r) => n + r.open, 0)}</strong><span>open feedback</span></div>
        <div className="stat"><strong>{drafts.length}</strong><span>drafts not yet published</span></div>
        <div className={`stat ${unowned.length ? "warn" : "good"}`}><strong>{unowned.length}</strong><span>active without owner or review</span></div>
      </div>
      <section className="admin-card">
        <h2><CalendarCheck size={16} />Reviews due <span>{due.length}</span></h2>
        {due.length === 0 && <p className="muted">Every review is up to date.</p>}
        <ul className="health">{due.map((r) => <Row key={r.kind + r.doc.id} r={r} right={<span className={`tier-tag review-${r.review.state}`}>{r.review.label}</span>} />)}</ul>
      </section>
      <section className="admin-card">
        <h2><Flag size={16} />Open feedback <span>{flagged.length}</span></h2>
        {flagged.length === 0 && <p className="muted">Nothing is waiting.</p>}
        <ul className="health">{flagged.map((r) => <Row key={r.kind + r.doc.id} r={r} right={<span className="tier-tag flagged">{r.open} open</span>} />)}</ul>
      </section>
      {(drafts.length > 0 || unowned.length > 0) && (
        <section className="admin-card">
          <h2>Needs attention <span>{drafts.length + unowned.length}</span></h2>
          <ul className="health">
            {drafts.map((r) => <Row key={"d" + r.kind + r.doc.id} r={r} right={<span className="tier-tag status-draft">Draft</span>} />)}
            {unowned.map((r) => <Row key={"u" + r.kind + r.doc.id} r={r} right={<span className="tier-tag review-soon">{!r.doc.owner ? "No owner" : "No review rhythm"}</span>} />)}
          </ul>
        </section>
      )}
    </div>
  );
}

function ActivitySection({ processes, standards, feedback }: { processes: Process[]; standards: Standard[]; feedback: FeedbackByTarget }) {
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  // the newest hundred first; "Show older" walks back through everything that was ever recorded
  const load = useCallback((before = 0) => {
    setError("");
    loadAudit(100, before).then((page) => {
      setEntries((shown) => (before && shown ? [...shown, ...page.entries] : page.entries));
      setMore(page.more);
    }, (e) => setError(e.message));
  }, []);
  useEffect(() => load(), [load]);
  const titles = useMemo(() => ({
    process: Object.fromEntries(processes.map((p) => [p.id, p.title])), standard: Object.fromEntries(standards.map((x) => [x.id, x.title])),
  }), [processes, standards]);
  // the names the page knows, by address: the people with roles, whoever appears in the log, whoever gave feedback
  const [people, setPeople] = useState<{ email: string; name?: string }[]>([]);
  useEffect(() => {
    let live = true;
    Promise.all([loadUsers().catch(() => []), loadMembers().catch(() => [])]).then(([u, m]) => { if (live) setPeople([...u, ...m]); });
    return () => { live = false; };
  }, []);
  const names = useMemo<Names>(() => {
    const out: Names = {};
    for (const p of people) if (p.name) out[p.email.toLowerCase()] = p.name;
    for (const list of [...Object.values(feedback.process), ...Object.values(feedback.standard)]) for (const f of list) if (f.author.email && f.author.name) out[f.author.email.toLowerCase()] = f.author.name;
    for (const e of entries ?? []) if (e.email && e.name && e.email.includes("@")) out[e.email.toLowerCase()] = e.name;
    return out;
  }, [feedback, entries, people]);
  return (
    <div className="admin-section">
      <p className="lead small">Every change to content, lists, roles, members, skills and the look, newest first.</p>
      {error && <LoadError what="The activity could not be loaded." error={error} onRetry={() => load(entries?.length ? entries[entries.length - 1].id : 0)} />}
      {!entries && !error && <Loading />}
      {entries && <section className="admin-card">
        <ul className="activity">
          {entries.map((e) => {
            const d = describeEntry(e, titles, names);
            const t = d.target;
            return (
              <li key={e.id}>
                <time dateTime={e.at}>{formatDateTime(e.at)}</time>
                <span>{d.person ? <b title={e.email}>{d.who}</b> : <span className="activity-portal">{d.who}</span>} {d.words}
                  {t && <> {t.code ? <code>{t.text}</code> : <span className={t.quoted ? "activity-doc" : ""} title={t.hint}>{t.text}</span>}</>}
                  {d.after && <> {d.after}</>}
                  {d.detail && <em> · {detailParts(d.detail, names).map((p, i) => p.colour
                    ? <span key={i} className="activity-colour"><span className="activity-swatch" style={{ background: p.colour }} aria-hidden="true" />{p.text}</span>
                    : p.person ? <span key={i} title={p.person}>{p.text}</span> : p.text)}</em>}</span>
              </li>
            );
          })}
          {entries.length === 0 && <li className="muted">Nothing has been changed yet.</li>}
        </ul>
        {more && <button className="btn small" onClick={() => load(entries[entries.length - 1].id)}>Show older</button>}
      </section>}
    </div>
  );
}

function SystemSection() {
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => { setError(""); loadSystem().then(setInfo, (e) => setError(e.message)); }, []);
  useEffect(load, [load]);
  if (error) return <LoadError page what="The set-up of this installation could not be loaded." error={error} onRetry={load} />;
  if (!info) return <Loading />;
  const provider = { dev: "Local development (user picker)", entra: "Microsoft Entra ID", google: "Google" }[info.provider] ?? info.provider;
  return (
    <div className="admin-section">
      <div className="stat-row">
        <div className="stat"><strong>{info.processes}</strong><span>patterns</span></div>
        <div className="stat"><strong>{info.standards}</strong><span>standards</span></div>
        <div className="stat"><strong>{info.skills}</strong><span>skills and review agents</span></div>
        <div className="stat"><strong>{info.assignments}</strong><span>roles given</span></div>
      </div>
      <section className="admin-card">
        <h2>How this installation is set up</h2>
        <table className="guide-table"><tbody>
          <tr><td>Sign-in</td><td>{provider}</td></tr>
          <tr><td>Address</td><td><a href={info.baseUrl}>{info.baseUrl}</a></td></tr>
          <tr><td>Notifications</td><td>{info.notify === "webhook" ? "Sent to a chat channel" : "Not sent to a chat: only noted in the portal’s own log"}</td></tr>
          <tr><td>Content</td><td>Kept by the portal. Every save is a version with a note, and can be restored. A copy can be written to files by whoever runs the portal.</td></tr>
        </tbody></table>
        <p className="muted small">These are set where the portal is installed, not here. Ask whoever runs the portal to change them.</p>
        <details className="system-tech">
          <summary>For the people who run the portal</summary>
          <ul className="small">
            <li>Sign-in: <code>PM_AUTH</code> ({info.provider}); address: <code>PM_BASE_URL</code>; notifications: <code>PM_NOTIFY</code>; admins named at installation: <code>PM_ADMINS</code>.</li>
            <li>A copy of the content and the skills as files: <code>server -export &lt;folder&gt;</code>.</li>
            <li>Every setting is described in <code>docs/backend.md</code> in the portal's source.</li>
          </ul>
        </details>
      </section>
    </div>
  );
}

export function AdminPage({ section, place, list, id, q: skillsQ, skillKind, skillSort, processes, standards, feedback, meta }: {
  section: AdminSection;
  /** The lists' two entries, Teams and Tools, at a list and an entry (`#/admin/teams/pillars/compute`). */
  place?: ListPlace; list?: CatalogList; id?: string;
  /** Admin › Skills: the search and the kind, from the address. */
  q?: string; skillKind?: Skill["kind"]; skillSort?: "updated";
  processes: Process[]; standards: Standard[]; feedback: FeedbackByTarget;
  /** When each was first published (`meta[id].publishedAt`): where the first review is counted from. */
  meta?: Partial<Record<TargetKind, MetaById>>;
}) {
  const perms = usePerms();
  const allowed = SECTIONS.filter((s) => (s.admin ? perms.admin : s.id === "lists" ? perms.catalog : true));
  const current = allowed.find((s) => s.id === section) ?? allowed[0];
  // which of the lists' two entries the address is at (the page itself moves it, going to a problem of the other)
  const listPlace = placeOfView({ place, list });
  // on a phone the sections are one row that scrolls sideways: the current one is brought into it
  const nav = useRef<HTMLElement>(null);
  useScrollFade(nav); // the cut edge fades: there is more to either side
  useEffect(() => {
    const box = nav.current, on = box?.querySelector<HTMLElement>("a.on");
    if (!box || !on || box.scrollWidth <= box.clientWidth) return;
    box.scrollLeft = Math.max(0, on.offsetLeft - box.offsetLeft - (box.clientWidth - on.offsetWidth) / 2);
  }, [current.id]);
  return (
    <div className={`page admin ${current.id === "code" ? "cm-admin" : ""}`}>
      {/* the frame draws the faded edges of the strip (a phone): the strip itself is never masked */}
      <div className="fade-frame admin-nav-frame">
      <nav ref={nav} className="admin-nav" aria-label="Admin">
        <p className="admin-nav-title">Admin</p>
        {allowed.flatMap((s) => (s.id === "lists"
          ? (["teams", "tools", "services"] as const).map((p) => {
            const on = current.id === "lists" && listPlace === p;
            const Icon = p === "teams" ? Users : p === "tools" ? Wrench : ConciergeBell;
            return <a key={p} className={on ? "on" : ""} aria-current={on ? "page" : undefined} href={href({ page: "admin", section: "lists", place: p })} title={PLACE_HEAD[p].lead}><Icon size={16} />{PLACE_HEAD[p].title}</a>;
          })
          : [<a key={s.id} className={current.id === s.id ? "on" : ""} aria-current={current.id === s.id ? "page" : undefined} href={href({ page: "admin", section: s.id })} title={s.hint}><s.icon size={16} />{s.label}</a>]))}
      </nav>
      </div>
      <div className="admin-main">
        {/* the code map has a heading of its own: the category or the file that is open */}
        {current.id !== "code" && <header className="admin-head">{current.id === "lists"
          ? <><h1>{PLACE_HEAD[listPlace].title}</h1><p className="lead">{PLACE_HEAD[listPlace].lead}</p></>
          : <><h1>{current.label}</h1><p className="lead">{current.hint}</p></>}</header>}
        {current.id === "access" && <UsersSection />}
        {current.id === "lists" && <CatalogPage processes={processes} standards={standards} editable place={place} list={list} id={id} />}
        {current.id === "skills" && <SkillsSection id={section === "skills" ? id : undefined} q={skillsQ} kindAt={skillKind} sortAt={skillSort} processes={processes} standards={standards} />}
        {current.id === "health" && <HealthSection processes={processes} standards={standards} feedback={feedback} meta={meta} />}
        {current.id === "activity" && <ActivitySection processes={processes} standards={standards} feedback={feedback} />}
        {current.id === "statistics" && <StatisticsSection />}
        {current.id === "theming" && <ThemeSection processes={processes} standards={standards} />}
        {current.id === "system" && <SystemSection />}
        {current.id === "code" && <CodeMapPage label={current.label} hint={current.hint} />}
      </div>
    </div>
  );
}
