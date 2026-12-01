import { compareNames } from "../lib/order";
import { useMemo, useState } from "react";
import { ArrowRight, Compass, ConciergeBell, Eye, History, ShieldCheck, Workflow } from "lucide-react";
import type { Catalog, FeedbackByTarget, Process, Standard } from "../types";
import { useCatalog } from "../lib/catalog";
import { sortBookmarks, useEngagement } from "../lib/engagement";
import { canDraft, useMe, usePerms } from "../lib/session";
import { agoText, mostViewed, recentlyUpdated, type MetaByKind } from "../lib/sorting";
import { rememberedMode } from "../lib/meaning";
import { go, href } from "../lib/store";
import { formatDate } from "../lib/dates";
import type { GroupKind } from "../lib/members";
import { groupEntry } from "../lib/groups";
import { NO_CATEGORY_LABEL, search, type FilterKey, type Result } from "../lib/search";
import { SearchBox } from "./SearchPage";
import { DocCard, docHref } from "./DocCard";
import { KindIcon, kindWord } from "./marks";
import { openCount } from "./Feedback";
import { AskForIt, engagementKnown } from "./Lists";
import "../search.css";

/** Home's one sentence on what the portal gives beyond reading: the Guide's own words. */
export const HOME_SKILLS = "From every pattern and standard the portal generates instructions an AI coding assistant can follow, and for standards a reviewer for pull requests: each has a Skills tab.";
/** How many bookmarks Home shows before "Show all". */
const FEW = 6;
/** How many entries the short lists of Home show. */
const SHELF = 5;
/** How many ways in each group of Browse shows before "Show all". */
const BROWSE_FEW = 6;

const WAYS: { key: Extract<FilterKey, "platform" | "practice" | "owner" | "category">; title: string; hint: string }[] = [
  { key: "platform", title: "By platform", hint: "Each opens the platform’s page" },
  { key: "practice", title: "By practice", hint: "Each opens the practice’s page" },
  { key: "owner", title: "By team", hint: "Each opens the team’s page" },
  { key: "category", title: "By category", hint: "Each shows what is filed under it, in the search" },
];
/** Where a way in leads: a platform, a practice or a team to its own page, a category to the search with its filter. */
const GROUP_OF_WAY: Partial<Record<(typeof WAYS)[number]["key"], GroupKind>> = { platform: "platform", practice: "practice", owner: "team" };
const wayHref = (catalog: Catalog, key: (typeof WAYS)[number]["key"], value: string) => {
  const group = GROUP_OF_WAY[key];
  return group && groupEntry(catalog, group, value) ? href({ page: "group", kind: group, id: value }) : href({ page: "search", [key]: [value] });
};

/** The start: one search over processes and standards, the three places (standards, services, patterns), what is new and used, and ways to browse. */
export function HomePage({ processes, standards, feedback, meta }: {
  processes: Process[]; standards: Standard[];
  /** Open feedback per process and standard, for the bookmarked cards. */
  feedback?: FeedbackByTarget;
  /** What the server says about each process and standard (dates, unpublished changes). */
  meta?: MetaByKind;
}) {
  const { catalog } = useCatalog();
  const [text, setText] = useState("");
  const me = useMe();
  const perms = usePerms();
  // a new search is made the way this person chose last (by words, by meaning, or both)
  const startSearch = () => {
    const mode = me.search?.meaning ? rememberedMode(me.user?.email) : "words";
    go({ page: "search", q: text, ...(mode === "words" ? {} : { mode }) });
  };
  // the server sends a never-published draft only to whoever may see it, so it counts for them
  const out = useMemo(() => search({ processes, standards, catalog, drafts: true }), [processes, standards, catalog]);
  const count = (kind: string) => out.options.type.find((o) => o.value === kind)?.count ?? 0;
  const nProcesses = count("process");
  const nStandards = count("standard");
  const nServices = catalog.services?.length ?? 0;
  const eng = useEngagement();
  const known = engagementKnown(eng); // until the use and the bookmarks are known, their sections stay away
  // the bookmarks, newest first; only what this person can see
  const marked = useMemo(() => {
    const byKey = new Map<string, Result>(out.results.map((r) => [`${r.kind}:${r.doc.id}`, r]));
    return sortBookmarks(eng.bookmarks).map((b) => byKey.get(`${b.kind}:${b.id}`)).filter((r): r is Result => !!r);
  }, [eng.bookmarks, out]);
  const [allMarked, setAllMarked] = useState(false);
  const [allWays, setAllWays] = useState<Partial<Record<string, boolean>>>({});
  // what is new and what is used: published only, never a draft (whoever may see one or not)
  const recent = useMemo(() => recentlyUpdated(out.results, meta, SHELF), [out, meta]);
  const viewed = known ? mostViewed(out.results, (r) => eng.countsOf(r.kind, r.doc.id).views, SHELF) : [];
  // By team also lists the teams that perform services, with how many (a team may own nothing and still be asked)
  const performs = (id: string) => (catalog.services ?? []).filter((x) => x.team === id).length;
  const ways = WAYS.map((w) => {
    const options: { value: string; label: string; count: number; services?: number }[] = out.options[w.key].filter((o) => o.count > 0).map((o) => ({ ...o, ...(w.key === "owner" && performs(o.value) ? { services: performs(o.value) } : {}) }));
    if (w.key === "owner") for (const t of catalog.teams) if (performs(t.id) && !options.some((o) => o.value === t.id)) options.push({ value: t.id, label: t.name, count: 0, services: performs(t.id) });
    if (w.key === "owner") options.sort((a, b) => compareNames(a.label, b.label));
    return { ...w, options };
  }).filter((w) => w.options.length > 0);
  const now = new Date();
  const maxViews = viewed[0]?.views ?? 0;

  return (
    <div className="page home-page">
      <div className="home-layout">
        <div className="home-main">
          <section className="home-search" aria-labelledby="home-title">
            {/* services are promised only when there are any */}
            <h1 id="home-title">{nServices > 0 ? "Find a standard, a service or a pattern" : "Find a standard or a pattern"}</h1>
            <p className="lead">{nServices > 0
              ? "The rules your work must meet, what other teams do for you when you ask, and how to get something done yourself, step by step."
              : "The rules your work must meet, and how to get something done yourself, step by step."}</p>
            {/* what the portal gives beyond reading, in the Guide's words ("What it is") */}
            <p className="home-skills muted">{HOME_SKILLS}</p>
            <SearchBox big autoFocus value={text} onChange={setText} onSubmit={startSearch} />
          </section>

          <div className="home-all">
            <a className="home-entry standard" href={href({ page: "standards" })} aria-label={`Standards, ${nStandards}`} aria-describedby="home-standard-what">
              <span className="home-entry-icon standard"><ShieldCheck size={20} aria-hidden="true" /></span>
              <span className="home-entry-text">
                <span className="home-entry-kind">Standards</span>
                <b>All standards</b><span className="muted" id="home-standard-what">The rules your work must meet</span>
              </span>
              <span className="home-entry-count">{nStandards}<span className="search-sr"> standards</span></span>
              <ArrowRight size={16} className="home-entry-go" aria-hidden="true" />
            </a>
            {nServices > 0 && (
              <a className="home-entry service" href={href({ page: "services" })} aria-label={`Services, ${nServices}`} aria-describedby="home-service-what">
                <span className="home-entry-icon service"><ConciergeBell size={20} aria-hidden="true" /></span>
                <span className="home-entry-text">
                  <span className="home-entry-kind">Services</span>
                  <b>All services</b><span className="muted" id="home-service-what">What other teams do for you when you ask</span>
                </span>
                <span className="home-entry-count">{nServices}<span className="search-sr"> services</span></span>
                <ArrowRight size={16} className="home-entry-go" aria-hidden="true" />
              </a>
            )}
            <a className="home-entry process" href={href({ page: "library" })} aria-label={`Patterns, ${nProcesses}`} aria-describedby="home-process-what">
              <span className="home-entry-icon process"><Workflow size={20} aria-hidden="true" /></span>
              <span className="home-entry-text">
                <span className="home-entry-kind">Patterns</span>
                <b>All patterns</b><span className="muted" id="home-process-what">How to get something done, step by step</span>
              </span>
              <span className="home-entry-count">{nProcesses}<span className="search-sr"> patterns</span></span>
              <ArrowRight size={16} className="home-entry-go" aria-hidden="true" />
            </a>
          </div>

          {known && marked.length > 0 && (
            <section className="home-bookmarks" aria-labelledby="home-bookmarks">
              <h2 id="home-bookmarks">Your bookmarks</h2>
              <ol className="cards">
                {(allMarked ? marked : marked.slice(0, FEW)).map((r) => (
                  <DocCard key={`${r.kind}:${r.doc.id}`} kind={r.kind} doc={r.doc} rigour={r.rigour} rules={r.rules} level={3}
                    openFeedback={openCount(feedback?.[r.kind]?.[r.doc.id] ?? [])} mayEdit={false}
                    meta={canDraft(perms, r.kind, r.doc) ? meta?.[r.kind]?.[r.doc.id] : undefined} />
                ))}
              </ol>
              {marked.length > FEW && (
                <button type="button" className="btn small home-bookmarks-more" aria-expanded={allMarked} onClick={() => setAllMarked(!allMarked)}>
                  {allMarked ? "Show fewer" : `Show all ${marked.length} bookmarks`}
                </button>
              )}
            </section>
          )}

          {(recent.length > 0 || viewed.length > 0) && (
            <div className="home-shelves">
              {recent.length > 0 && (
                <section className="home-shelf" data-shelf="recent" aria-labelledby="home-recent">
                  <h2 id="home-recent"><History size={15} aria-hidden="true" />Recently updated</h2>
                  <ol className="home-rank">
                    {recent.map(({ item: r, at }) => (
                      <ShelfRow key={`${r.kind}:${r.doc.id}`} r={r} sub={subOf(r, catalog)}
                        figure={<time dateTime={at} title={formatDate(at)}>{agoText(at, now)}</time>} />
                    ))}
                  </ol>
                </section>
              )}
              {viewed.length > 0 && (
                <section className="home-shelf" data-shelf="viewed" aria-labelledby="home-viewed">
                  <h2 id="home-viewed"><Eye size={15} aria-hidden="true" />Most viewed</h2>
                  <ol className="home-rank">
                    {viewed.map(({ item: r, views }) => (
                      <ShelfRow key={`${r.kind}:${r.doc.id}`} r={r} sub={subOf(r, catalog)}
                        figure={<>
                          <span className={`home-rank-bar ${r.kind}`} aria-hidden="true"><i style={{ width: `${Math.max(8, Math.round((views / maxViews) * 100))}%` }} /></span>
                          <span className="home-rank-n">{views}<span className="search-sr"> {views === 1 ? "view" : "views"}</span></span>
                        </>} />
                    ))}
                  </ol>
                </section>
              )}
            </div>
          )}

          <AskForIt className="home-ask" />
        </div>

        {ways.length > 0 && (
          <aside className="home-browse" aria-labelledby="home-browse-title">
            <h2 id="home-browse-title" className="home-browse-title"><Compass size={16} aria-hidden="true" />Browse</h2>
            {ways.map(({ key, title, hint, options }) => (
              <section key={key} className="home-group" data-browse={key} aria-labelledby={`home-${key}`}>
                <h3 id={`home-${key}`}>{title}</h3>
                <p className="muted small">{hint}</p>
                <ul className="home-links" id={`home-links-${key}`}>
                  {(allWays[key] ? options : options.slice(0, BROWSE_FEW)).map((o) => (
                    <li key={o.value}>
                      <a className="chip" href={wayHref(catalog, key, o.value)} aria-label={`${o.label}, ${[o.count ? `${o.count} ${o.count === 1 ? "result" : "results"}` : "", o.services ? `performs ${o.services} ${o.services === 1 ? "service" : "services"}` : ""].filter(Boolean).join(", ")}`}>
                        {o.label}<span className="chip-count" aria-hidden="true">({[o.count ? String(o.count) : "", o.services ? `${o.services} ${o.services === 1 ? "service" : "services"}` : ""].filter(Boolean).join(" · ")})</span>
                      </a>
                    </li>
                  ))}
                </ul>
                {options.length > BROWSE_FEW && (
                  <button type="button" className="home-links-more" aria-expanded={!!allWays[key]} aria-controls={`home-links-${key}`}
                    onClick={() => setAllWays({ ...allWays, [key]: !allWays[key] })}>
                    {allWays[key] ? "Show fewer" : `Show all ${options.length}`}
                  </button>
                )}
              </section>
            ))}
          </aside>
        )}
      </div>
    </div>
  );
}

/** What a row of Home's short lists says under the title: the category and the team that maintains it. */
function subOf(r: Result, catalog: ReturnType<typeof useCatalog>["catalog"]): string {
  const cat = r.doc.category ? catalog.categories.find((c) => c.id === r.doc.category)?.name ?? r.doc.category : NO_CATEGORY_LABEL;
  const owner = r.doc.owner ? catalog.teams.find((t) => t.id === r.doc.owner)?.name ?? r.doc.owner : "";
  return [cat, owner].filter(Boolean).join(" · ");
}

/** One row of a short list on Home: the kind mark, the title and what it is about, a figure on the right. */
function ShelfRow({ r, sub, figure }: { r: Result; sub: string; figure: React.ReactNode }) {
  const word = kindWord(r.kind);
  const title = typeof r.doc.title === "string" && r.doc.title ? r.doc.title : r.doc.id;
  return (
    <li data-kind={r.kind} data-id={r.doc.id}>
      <a className="home-rank-row" href={docHref(r.kind, r.doc.id)}>
        <span className={`home-rank-mark ${r.kind}`} title={word}><KindIcon kind={r.kind} size={14} /><span className="search-sr">{word}: </span></span>
        <span className="home-rank-text">
          <span className="home-rank-title">{title}</span>
          <span className="home-rank-sub">{sub}</span>
        </span>
        <span className="home-rank-figure">{figure}</span>
      </a>
    </li>
  );
}
