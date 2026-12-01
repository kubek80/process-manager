import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, ConciergeBell, ExternalLink, PencilLine, SearchX, Share2, Users } from "lucide-react";
import { ShareDialog } from "./ShareDialog";
import type { Process, Service } from "../types";
import { useCatalog } from "../lib/catalog";
import { canManageLists, ownsServiceButCannotChange } from "../lib/rights";
import { usePerms } from "../lib/session";
import { findServices, formName, formWords, SERVICE_CHANGED_BY, knownServicesView, serviceOf, serviceOtherNames, serviceTeams, serviceUses } from "../lib/services";
import { go, href, type ServicesView } from "../lib/store";
import { GroupLink } from "./GroupParts";
import { RichText } from "./RichText";
import { itemWords } from "../lib/diff";
import { ChosenFilters, PageSize, Pager, ResultsFoot, SearchBox, toResults } from "./Lists";
import { DEFAULT_PAGE_SIZE, PAGE_SIZES, pageOf, sizeOf, usePageSize } from "../lib/paging";
import { DROPPED_FILTER_TEXT } from "../lib/search";
import { notify } from "./ui";
import { RequestButton, ServiceCard } from "./ServiceBox";
import { Fact } from "./marks";
import "../lists.css";
import "../detail.css";
import "../search.css";
import "../group.css";
import "../services.css";

/** The quiet mark of a service: a word and a picture of its own, never the colours of processes or standards. */
export function ServiceMark() {
  return <span className="kind-tag service"><ConciergeBell size={13} aria-hidden="true" />Service</span>;
}


/**
 * The place Services: every service, found by its name, summary, team or description, and by the
 * team that performs it; each with the team as a link and the button that opens its front-door
 * form. The search and the team chosen are in the address.
 */
export function ServicesPage({ q, team, at, size: sizeAt }: ServicesView) {
  const { catalog } = useCatalog();
  const perms = usePerms();
  const [text, setText] = useState(q ?? "");
  // the address wins when it changes (Back, a link); typing changes the address in place
  useEffect(() => { setText(q ?? ""); }, [q]);
  // a new search or team starts again on the first page; the page is in the address, so a link and Back show the same
  const [mySize, setSize] = usePageSize();
  // the page size the person sees is in the address whenever it is not the built-in one, so that a
  // page number in a link means the same to whoever opens it
  const size = sizeAt ? sizeOf(sizeAt) : mySize;
  const sized = (n: number) => (n !== DEFAULT_PAGE_SIZE ? { size: n } : {});
  const set = (next: ServicesView, n = size) => go({ page: "services", ...next, ...sized(n) }, { replace: true });
  const results = useRef<HTMLParagraphElement>(null);
  // a team that performs no service (an old link, a typo) is dropped, and the address with it
  const known = knownServicesView(catalog, { q, team });
  useEffect(() => {
    if (!known) return;
    set(known);
    // a team that exists but performs no service is named; one not in the lists is a filter that no longer exists
    const named = catalog.teams.find((t) => t.id === team)?.name;
    notify.note(named ? `${named} performs no service, so the filter was left out.` : DROPPED_FILTER_TEXT);
  }, [known?.q, known?.team, !!known]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = catalog.services ?? [];
  const teams = serviceTeams(catalog);
  const found = findServices(catalog, text, known ? undefined : team);
  const page = pageOf(found.length, at ?? 1, size);
  const shown = found.slice(page.start, page.end);
  const toPage = (n: number) => { go({ page: "services", q: text, team, at: n, ...sized(size) }); toResults(results.current); };
  // a page number past the end is put right in place
  useEffect(() => {
    if (at && found.length > 0 && page.page !== at) go({ page: "services", q: text, team, ...sized(size), ...(page.page > 1 ? { at: page.page } : {}) }, { replace: true });
  }, [at, page.page, found.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const manager = canManageLists(perms);
  const chosenTeam = !known && team ? teams.find((t) => t.id === team) : undefined;
  return (
    <div className="page services-page">
      <div className="head-row">
        <div className="head-text">
          <h1>Services</h1>
          <p className="lead">Work another team does for you when you ask: you fill in their form, they do it. A pattern is how to get something done yourself, step by step; a standard is a rule your work must meet.</p>
        </div>
      </div>
      {all.length === 0 ? (
        <div className="svc-empty">
          <p>No services are listed yet. A service is work another team does for you when you ask, through its request form; the people who manage the lists add them.</p>
          {manager && <p className="muted">Add the first one in <a href={href({ page: "admin", section: "lists", place: "services" })}>Admin › Services</a>: its name, the team that performs it and its request form.</p>}
        </div>
      ) : (
        <>
          {/* the search and the choice of team as on the other lists: the wide search box, the
              chosen team as a chip with its way to remove it */}
          <div className="svc-bar">
            <SearchBox live value={text} onChange={(v) => { setText(v); set({ q: v, team }); }} label="Search services"
              placeholder="Search services: DNS, firewall, test…" shortPlaceholder="e.g. DNS, firewall, test" />
            {teams.length > 1 && (
              <label className="svc-team-filter"><span>Performed by</span>
                <select aria-label="Performed by" value={known ? "" : team ?? ""} onChange={(e) => set({ q: text, team: e.target.value || undefined })}>
                  <option value="">Any team</option>
                  {teams.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.count})</option>)}
                </select>
              </label>
            )}
          </div>
          {chosenTeam && <ChosenFilters chosen={[{ key: "team", name: "Performed by", value: chosenTeam.name, remove: () => set({ q: text, team: undefined }) }]} onClear={() => set({ q: text })} clearAll={false} fallback={() => document.querySelector<HTMLElement>(".svc-team-filter select")} />}
          <div className="svc-results-bar">
            <p ref={results} tabIndex={-1} className="svc-count muted" role="status">{page.pages > 1
              ? `Showing ${page.first}–${page.last} of ${found.length === all.length ? `${all.length} services` : `${found.length} services (of ${all.length})`}`
              : found.length === all.length ? `${all.length} service${all.length === 1 ? "" : "s"}` : `${found.length} of ${all.length} services`}</p>
            {found.length > PAGE_SIZES[0] && <PageSize size={size} onSize={(n) => { setSize(n); set({ q: text, team }, n); }} label="Services per page" />}
            <Pager page={page} onPage={toPage} label="Pages of services" compact />
          </div>
          {found.length === 0
            ? (
              <div className="list-empty search-empty svc-none">
                <span className="list-empty-icon" aria-hidden="true"><SearchX size={22} /></span>
                <h2>Nothing found</h2>
                <p className="muted">{text.trim() ? <>No service matches “{text.trim()}”{chosenTeam ? <> among those of {chosenTeam.name}</> : null}.</> : <>No service matches.</>} Try fewer words{chosenTeam ? ", or any team" : ""}{text.trim() && <>, or look for it in <a href={href({ page: "search", q: text.trim() })}>standards and patterns</a></>}.</p>
              </div>
            )
            : (
              <ol className="cards svc-cards">
                {shown.map((s) => (
                  <ServiceCard key={s.id} service={s} team={catalog.teams.find((t) => t.id === s.team)?.name ?? s.team} />
                ))}
              </ol>
            )}
          <ResultsFoot page={page} onPage={toPage} label="Pages of services, at the end" size={size} onSize={(n) => { setSize(n); set({ q: text, team }, n); }} />
        </>
      )}
    </div>
  );
}

/**
 * The page of one service: what it is, the team that performs it, the one main button that opens
 * its request form, its description and the processes whose steps request it.
 */
export function ServicePage({ id, processes }: { id: string; processes: Process[] }) {
  const { catalog } = useCatalog();
  const perms = usePerms();
  const s = serviceOf(catalog, id)!;
  const team = catalog.teams.find((t) => t.id === s.team);
  const uses = serviceUses(processes, id);
  const [sharing, setSharing] = useState(false);
  return (
    <div className="page service-page">
      {sharing && <ShareDialog info={{ kind: "service", id, title: s.name, summary: s.summary }} onClose={() => setSharing(false)} />}
      {/* the head of a pattern's page: the way back, the kind and who performs it in one row; the
          name and what it is; then the way to ask on a line of its own, always in the same place */}
      <header className="doc-head svc-head">
        <div className="doc-kicker">
          <a className="back" href={href({ page: "services" })}><ArrowLeft size={16} aria-hidden="true" />All services</a>
          <ServiceMark />
          <span className="doc-owner svc-performed"><Fact icon={Users}>Performed by {team ? <GroupLink kind="team" id={team.id}>{team.name}</GroupLink> : s.team}</Fact></span>
        </div>
        <div className="doc-head-row">
          <div className="doc-head-text">
            <h1>{s.name}</h1>
            {/* its other names stay with its name, as an architecture's */}
            {serviceOtherNames(s).length > 0 && <p className="svc-also">Also called {serviceOtherNames(s).join(", ")}</p>}
            {s.summary?.trim() ? <p className="lead">{s.summary}</p> : null}
          </div>
          <div className="head-actions">
            {canManageLists(perms) && <a className="btn" href={href({ page: "admin", section: "lists", place: "services", list: "services", id })}><PencilLine size={15} aria-hidden="true" />Edit in Admin › Services</a>}
            {/* the same Share as a pattern's or a standard's: the address of this page */}
            <button type="button" className="btn small share-btn" onClick={() => setSharing(true)} aria-haspopup="dialog"><Share2 size={15} aria-hidden="true" /><span className="engage-label">Share</span></button>
          </div>
        </div>
        <div className="svc-ask"><RequestButton service={s} size="primary" host /></div>
        {ownsServiceButCannotChange(perms, s.team) && <p className="muted small svc-changed-by">{SERVICE_CHANGED_BY}</p>}
      </header>

      <div className="svc-body">
        <section className="svc-description" aria-labelledby="svc-about">
          <h2 id="svc-about" className="group-h">About this service</h2>
          {s.description?.trim() ? <RichText html={s.description} /> : <p className="muted">No description yet.</p>}
        </section>
        <section className="svc-used" aria-labelledby="svc-used">
          <h2 id="svc-used" className="group-h">Used in</h2>
          {uses.length === 0
            ? <p className="muted">No pattern requests this service yet.</p>
            : (
              <ul className="svc-uses">
                {uses.map((u) => (
                  <li key={u.process.id}>
                    <a href={href({ page: "process", id: u.process.id, tab: "flow" })}><strong>{u.process.title}</strong>{u.retired && <em className="svc-retired"> (retired)</em>}</a>
                    <ul>
                      {u.steps.map((st) => (
                        <li key={st.id}><a href={href({ page: "process", id: u.process.id, tab: "flow", item: st.id })}>{itemWords({ what: `Step ${st.number}`, label: st.title })}</a></li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
        </section>
      </div>
    </div>
  );
}
