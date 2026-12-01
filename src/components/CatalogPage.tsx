import { compareNames } from "../lib/order";
import { aWord, KIND_ORDER } from "../lib/kinds";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowRight, ArrowUp, ArrowUpRight, Boxes, CircleAlert, Code2, Compass, ConciergeBell, Server, ExternalLink, Layers, Network, Plus, Search, Shapes, Signpost, Tag, Trash2, Users, UsersRound, Wrench, Columns3 } from "lucide-react";
import type { Catalog, Contacts, Issue, Membership, PathSymbol, Process, Standard } from "../types";
import { PATH_SYMBOLS, PathMark, PathSymbolIcon } from "./marks";
import { otherNames } from "../lib/paths";
import { GroupMembers } from "./TeamMembers";
import { ContactFields } from "./ContactFields";
import { ContactList, PartOf, RankMark } from "./GroupParts";
import { EntryIcon } from "./EntryIcon";
import { IconField } from "./IconField";
import { hasMembers, membersOf, type GroupKind } from "../lib/members";
import { KIND_OF_LIST, NO_DOMAIN, NO_PILLAR, NO_TRIBE, ownFirst, type GroupingList, partOf, summaryLine, teamChoices, teamSections, tidyLists, withScheme } from "../lib/groups";
import { groupRank } from "../lib/rights";
import { useChangeBlocked, usePerms } from "../lib/session";
import { slugify, uniqueId } from "../lib/edit";
import { docCount, removeHint, useCatalog } from "../lib/catalog";
import { useDraft } from "../lib/draft";
import { BehindBanner, ConflictDialog, SaveBar } from "./Editing";
import { go, href, loadMembers, PLACE_LISTS, placeOfList, type CatalogList, type ListPlace, loadDraftUses, type DraftUses } from "../lib/store";
import { hasErrors, validateCatalog } from "../lib/validate";
import { checkerSummary, issueText, listIssueField, listIssuePlace, refusalText } from "../lib/editing";
import { focusWhenShown, useFieldMarks } from "../lib/fieldMarks";
import { addressedList, searchStays, tabAfterKey } from "../lib/listTabs";
import { Alert } from "./Alert";
import { Field, IssueList, notify, unavailable, useScrollFade, whileViewing } from "./ui";
import { onDemand } from "./OnDemand";
import { listsStep } from "../lib/listsUndo";
import { steppedMessage } from "../lib/editing";
import { RichText } from "./RichText";
import { focusSoon } from "../lib/focus";
import { announce } from "../lib/announce";
import { plainOfHtml, RICH_MAX } from "../lib/richText";
import { USUAL_HEADINGS } from "../lib/services";
// the editor of a service's description is loaded only where it is used: Admin › Services
// the editor is fetched only here; when it cannot be, only this box says so: the description shows
// as it is stored, the rest of the lists' one draft stays, and Save still works
const RichEditor = onDemand(() => import("./RichEditor"), "The editor of the description", { loading: <p className="muted small">Loading the editor…</p> });

type Key = "teams" | "pillars" | "tribes" | "domains" | "practices" | "platforms" | "categories" | "tools" | "patterns" | "tiers" | "paths" | "environments" | "languages" | "services";
type Row = { id: string; name: string; contact?: string; contacts?: Contacts; url?: string; description?: string; icon?: string; symbol?: PathSymbol; alsoCalled?: string[]; pillar?: string; tribe?: string; domain?: string;
  summary?: string; team?: string; form?: string; formLabel?: string };

const KINDS: Record<Key, {
  title: string; noun: string; icon: typeof Users; blurb: string;
  fields: { field: "contact" | "url" | "description"; label: string; placeholder: string; long?: boolean; max?: number }[];
}> = {
  teams: {
    title: "Teams", noun: "team", icon: Users,
    blurb: "Maintain patterns and standards, and take part in them.",
    fields: [], // the details of a team, practice or platform are ContactFields
  },
  pillars: {
    title: "Pillars", noun: "pillar", icon: Columns3,
    blurb: "Groups of teams. A team can be part of one pillar, and a pillar part of one tribe; all of it is optional.",
    fields: [{ field: "description", label: "What it is", placeholder: "e.g. The teams that run compute and storage", long: true, max: 600 }],
  },
  tribes: {
    title: "Tribes", noun: "tribe", icon: UsersRound,
    blurb: "Groups of pillars. A pillar can be part of one tribe, and a tribe part of one domain; all of it is optional.",
    fields: [{ field: "description", label: "What it is", placeholder: "e.g. The teams that build how customers pay", long: true, max: 600 }],
  },
  domains: {
    title: "Domains", noun: "domain", icon: Network,
    blurb: "Groups of tribes. A tribe can be part of one domain; a domain without tribes is fine.",
    fields: [{ field: "description", label: "What it is", placeholder: "e.g. Everything customers use to buy from us", long: true, max: 600 }],
  },
  practices: {
    title: "Practices", noun: "practice", icon: Compass,
    blurb: "Ways of working, such as cyber security or engineering.",
    fields: [], // the details of a team, practice or platform are ContactFields
  },
  platforms: {
    title: "Platforms", noun: "platform", icon: Boxes,
    blurb: "Systems and services people get access to or build on.",
    fields: [], // the details of a team, practice or platform are ContactFields
  },
  categories: {
    title: "Categories", noun: "category", icon: Tag,
    blurb: "How patterns and standards are grouped for readers.",
    fields: [{ field: "description", label: "What belongs here", placeholder: "e.g. Getting and changing cloud accounts", long: true }],
  },
  tools: {
    title: "Tools", noun: "tool", icon: Wrench,
    blurb: "Systems that steps are done in. Steps pick one from this list.",
    fields: [
      { field: "url", label: "Link", placeholder: "https://…" },
      { field: "description", label: "What it is used for", placeholder: "One sentence on what people do in this tool", long: true },
    ],
  },
  patterns: {
    title: "Architectures", noun: "architecture", icon: Shapes,
    blurb: "Ways systems are built, such as event-driven or microservices. Patterns and standards are tagged with the ones they are about, and readers filter by them.",
    fields: [{ field: "description", label: "What it means", placeholder: "e.g. Services react to events instead of calling each other", long: true }],
  },
  tiers: {
    title: "Application tiers", noun: "tier", icon: Layers,
    blurb: "A pattern applies to every tier or to a chosen few. Most critical first.",
    fields: [{ field: "description", label: "What makes an application this tier", placeholder: "e.g. Outage stops the business", long: true }],
  },
  paths: {
    title: "Paths", noun: "path", icon: Signpost,
    blurb: "Which path a pattern or standard is for: something new, something that exists, the ready-made way. Each has a picture; readers see them in this order.",
    fields: [{ field: "description", label: "What it means", placeholder: "e.g. Something new is built from scratch", long: true }],
  },
  environments: {
    title: "Environments", noun: "environment", icon: Server,
    blurb: "Where things run. In the order work moves through them.",
    fields: [{ field: "description", label: "Notes", placeholder: "e.g. Production-like, used for final checks", long: true }],
  },
  languages: {
    title: "Languages", noun: "language", icon: Code2,
    blurb: "Some patterns only apply to one language. Most apply to any.",
    fields: [{ field: "description", label: "Notes", placeholder: "e.g. Includes TypeScript", long: true }],
  },
  services: {
    title: "Services", noun: "service", icon: ConciergeBell,
    blurb: "What a team does for others on request, with the form to ask for it. A step of a pattern can request one.",
    fields: [], // the details of a service are its own fields (ServiceFields)
  },
};
/**
 * The lists are two places (`PLACE_LISTS` in the store): Teams and Tools, in the top bar and in
 * Admin. A place's tabs are one row in two sets that stand a little apart, each a tablist named
 * for screen readers (no label on the screen): Teams with the lists that group them, then
 * practices and platforms; tools with the lists that file things, then where rules apply. A set
 * wraps as a whole; where its row is still too wide (a phone), it scrolls sideways with its cut
 * edge faded. For the keyboard the place's tabs are one set (`tabAfterKey`).
 */
const GROUPS: Record<ListPlace, { id: string; name: string; keys: Key[] }[]> = {
  teams: [
    { id: "who", name: "Teams and how they are grouped", keys: ["teams", "pillars", "tribes", "domains"] },
    { id: "groups", name: "Practices and platforms", keys: ["practices", "platforms"] },
  ],
  tools: [
    { id: "what", name: "Tools and how things are filed", keys: ["tools", "categories", "patterns"] },
    { id: "where", name: "Where rules apply", keys: ["tiers", "paths", "environments", "languages"] },
  ],
  // one list: no row of tabs, the place's heading says what it is
  services: [{ id: "services", name: "Services", keys: ["services"] }],
};
/** What each place says at the top, for readers and in Admin. */
export const PLACE_HEAD: Record<ListPlace, { title: string; lead: string }> = {
  teams: { title: "Teams", lead: "Who owns what, how teams are grouped in pillars, tribes and domains, who belongs to each team, platform and practice, and how to reach them." },
  tools: { title: "Tools", lead: "The systems used for the work, how things are filed, and where rules apply." },
  services: { title: "Services", lead: "What teams do for others on request: who performs each one and the form to ask for it." },
};
/** What a section of the grouped teams is called where it has no domain. */
const SECTION_WORDS = { "no-domain": NO_DOMAIN, "no-tribe": NO_TRIBE, "no-pillar": NO_PILLAR, all: "" } as const;
/** Lists an organisation may leave empty: readers see them only once they have entries. */
const OPTIONAL: Key[] = ["patterns", "pillars", "tribes", "domains"];
/** The place of an id in an order kept from before (new ones after). */
const rank = (order: string[], id: string) => { const i = order.indexOf(id); return i < 0 ? order.length : i; };

/**
 * Whether the person is typing in a text field inside `within` (the entry's fields): it has the
 * keyboard. What would move under their typing waits until they leave it.
 */
function useTyping(within: string): boolean {
  // the field typed in, while it keeps the keyboard: leaving it (to another field too) ends the typing;
  // a field only visited, never typed in, holds nothing back. The same for a new and an existing entry.
  // Worked out at render from the field that had the last input (noted in the input's capture, before
  // React handles it, without a render of its own: a render in between would undo a controlled field).
  const typedIn = useRef<Element | null>(null);
  const [, bump] = useState(0);
  useEffect(() => {
    const input = (e: Event) => {
      const el = e.target as Element | null;
      if (el?.closest?.(within) && el.matches("input:not([type=checkbox]):not([type=radio]), textarea, [contenteditable=true]")) typedIn.current = el;
    };
    const left = () => setTimeout(() => {
      if (typedIn.current && document.activeElement !== typedIn.current && !typedIn.current.contains(document.activeElement)) { typedIn.current = null; bump((n) => n + 1); }
    }, 0);
    document.addEventListener("input", input, true);
    document.addEventListener("focusout", left, true);
    return () => { document.removeEventListener("input", input, true); document.removeEventListener("focusout", left, true); };
  }, [within]);
  return !!typedIn.current && typeof document !== "undefined" && document.activeElement === typedIn.current;
}

/**
 * Whether a press (pointer down until its click has landed) is under way: what would move under the
 * pointer (the list of what is to fix shrinking as a field is left) waits until it is over.
 */
function usePressing(): boolean {
  const [pressing, setPressing] = useState(false);
  useEffect(() => {
    const down = () => setPressing(true);
    const up = () => setTimeout(() => setPressing(false), 0);
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", up, true);
    return () => { document.removeEventListener("pointerdown", down, true); document.removeEventListener("pointerup", up, true); document.removeEventListener("pointercancel", up, true); };
  }, []);
  return pressing;
}

/** The lists whose names must tell their entries apart (`otherNameClashes(…, unique)`). */
const UNIQUE_NAMES: Key[] = ["services", "patterns"];
/** The lists that group other entries of the lists (pillars group teams, tribes pillars, domains tribes), not processes and standards. */
const INNER: Partial<Record<Key, { of: "teams" | "pillars" | "tribes"; noun: string; many: string; field: "pillar" | "tribe" | "domain" }>> = {
  pillars: { of: "teams", noun: "team", many: "teams", field: "pillar" },
  tribes: { of: "pillars", noun: "pillar", many: "pillars", field: "tribe" },
  domains: { of: "tribes", noun: "tribe", many: "tribes", field: "domain" },
};
/** The lists whose entries have other names ("golden path", "EDA"), found by the search. */
const WITH_OTHER_NAMES: Key[] = ["paths", "patterns", "services"];
/** The lists whose entries have members. */
const GROUP_OF: Partial<Record<Key, GroupKind>> = { teams: "team", practices: "practice", platforms: "platform" };
const ORDERED: Key[] = ["tiers", "paths", "environments"]; // lists whose order means something (the paths: the order of the lanes of "Which path is this for")
/** The lists whose entries can have an icon. */
const WITH_ICON: Key[] = ["tools", "languages"];

interface Use { process: Process | Standard; how: string }

function usesOf(key: Key, id: string, processes: (Process | Standard)[]): Use[] {
  const out: Use[] = [];
  for (const p of processes) {
    const how: string[] = [];
    if (key === "teams") {
      if (p.owner === id) how.push("requirements" in p ? "issues this standard" : "owns it");
      if ("actors" in p && p.actors?.some((a) => a.teamId === id)) how.push("takes part");
    } else if (key === "practices" || key === "platforms" || key === "categories") {
      const field = key === "practices" ? "practice" : key === "platforms" ? "platform" : "category";
      if (p[field] === id) how.push(key === "categories" ? "grouped here" : `belongs to this ${field}`);
    } else if (key === "paths") {
      if (Array.isArray(p.paths) && p.paths.includes(id)) how.push("is for this path");
    } else if (key === "patterns") {
      if (Array.isArray(p.patterns) && p.patterns.includes(id)) how.push("tagged with this architecture");
    } else if (INNER[key]) {
      // tribes and domains group entries of the lists, not documents
    } else if (key === "tools" || key === "services") {
      const n = "steps" in p ? p.steps?.filter((s) => (key === "tools" ? s.tool : s.service) === id).length ?? 0 : 0;
      if (n) how.push(`${n} step${n > 1 ? "s" : ""}`);
    } else if (key === "tiers" || key === "environments" || key === "languages") {
      const inReq = "requirements" in p && Array.isArray(p.requirements) && p.requirements.some((r) => r?.[key]?.includes(id));
      if (p[key]?.includes(id)) how.push(key === "languages" ? "specific to this language" : `applies to this ${key === "tiers" ? "tier" : "environment"}`);
      else if (inReq) how.push("one of its requirements");
    }
    if (how.length) out.push({ process: p, how: how.join(" · ") });
  }
  return out;
}

/** Standards first, then patterns (`KIND_ORDER`), each kind in the order found. */
const sortByKind = (uses: Use[]) => KIND_ORDER.flatMap((k) => uses.filter((u) => ("requirements" in u.process ? "standard" : "process") === k));
/** The lists whose rows all use an entry the same way ("tagged with this architecture"): said by the heading, not on every row. */
const SAME_HOW: Key[] = ["patterns", "paths", "categories", "practices", "platforms"];

/** What uses something, counted by kind: "2 processes and 1 standard". */
/** A document that was never published: a draft, whoever may see it. */
const unpublished = (d: Process | Standard) => d.status === "draft";
const countOf = (uses: Use[]) => docCount(uses.filter((u) => !("requirements" in u.process)).length, uses.filter((u) => "requirements" in u.process).length);

/** The lists without empty optional fields: what is compared with the saved lists, and saved (`tidyLists`). */
const tidyCatalog = tidyLists;

/**
 * The lists, in one of their two places (Teams, Tools). Read-only it is a directory for everyone;
 * editable it is Admin › Teams and Admin › Tools: one page and one draft of the one document of
 * the lists, whichever place it shows.
 */
export function CatalogPage({ processes, standards, editable: editor, place: routePlace, list: routeList, id: routeId, q: routeQ }: {
  processes: Process[]; standards: Standard[]; editable: boolean;
  /** The place, the list and the entry the address names (`#/teams/platforms/google-cloud`). */
  place?: ListPlace; list?: CatalogList; id?: string;
  /** A reader's search, from the address (Admin's editing lists keep theirs on the page). */
  q?: string;
}) {
  const { catalog, version, save, reload } = useCatalog();
  const viewOnly = useChangeBlocked(); // viewing as somebody else: Save is unavailable, the changes stay
  const docs = useMemo<(Process | Standard)[]>(() => [...processes, ...standards], [processes, standards]);
  const d = useDraft<Catalog>({ docKey: "catalog", saved: catalog, version, tidy: tidyCatalog, save, reload, what: "the lists", editable: editor });
  const { draft, clean, dirty } = d;
  // viewing as somebody else: the fields are read, not changed (the form is described once by the
  // viewing-as sentence, `whileViewing` on its fieldset); nothing typed reaches the draft
  const setDraft: typeof d.change = viewOnly ? () => {} : d.change;
  // a save the server refused reads like a problem the page found itself: by name, never by place
  // "… removed" says what the save will do: a refused save takes it back, so it never stands beside the refusal
  const removedNotes = useRef<number[]>([]);
  // "… removed" with Undo undoes its own removal or is gone: the next change of the draft ends it
  // (compared by content with the lists as the removal left them: a new object with the same
  // content, such as the save's own answer, is no change)
  const removedFresh = useRef(false);
  const removedLeft = useRef("");
  useEffect(() => {
    if (!removedNotes.current.length) return;
    const now = JSON.stringify(draft);
    if (removedFresh.current) { removedFresh.current = false; removedLeft.current = now; return; }
    if (now === removedLeft.current) return;
    removedNotes.current.forEach((n) => notify.dismiss(n)); removedNotes.current = [];
  }, [draft]);
  const removeWhy = useId();
  const rowId = useId();
  useEffect(() => {
    if (!d.error) return;
    removedNotes.current.forEach((n) => notify.dismiss(n)); removedNotes.current = [];
    notify.error("The lists could not be saved.", refusalText(d.error, "lists", clean), undefined, "lists-save"); d.clearError();
  }, [d.error]); // eslint-disable-line react-hooks/exhaustive-deps
  const [key, setKeyHere] = useState<Key>(routeList ?? PLACE_LISTS[routePlace ?? "teams"][0]);
  const [selected, setSelectedHere] = useState<string | null>(routeId ?? null);
  // The reader's places keep the list and the entry in the address (a link, Back, the group page's
  // back link lead to them); Admin keeps them on the page, and follows an address that names an
  // entry ("Edit in Admin › Teams", Back) or the other place without leaving the page: its unsaved
  // changes stay
  const keyRef = useRef(key);
  keyRef.current = key;
  // Admin: the list and the entry last shown in each place, so that going back to it by its menu
  // entry finds it where it was left
  const lastIn = useRef<Partial<Record<ListPlace, { key: Key; selected: string | null }>>>({});
  useEffect(() => {
    const back = editor && !routeList ? lastIn.current[routePlace ?? "teams"] : undefined;
    const a = back && placeOfList(keyRef.current) !== (routePlace ?? "teams") ? { list: back.key, id: back.selected }
      : addressedList<Key, ListPlace>(editor, routePlace ?? "teams", routeList, routeId, keyRef.current, (p) => PLACE_LISTS[p][0], placeOfList);
    if (!a) return;
    // the search belongs to the list: another list (another tab, the other place) starts without one
    if (!searchStays(keyRef.current, a.list)) { setQHere(""); searchSays.current = ""; }
    setKeyHere(a.list); keyRef.current = a.list; setSelectedHere(a.id); if (editor) setAdding(false);
  }, [editor, routePlace, routeList, routeId]);
  const place = placeOfList(key);
  useEffect(() => { lastIn.current[placeOfList(key)] = { key, selected }; }, [key, selected]);
  // a reader's search is in the address with the list and the entry (replaced in place, as the lists do)
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const readerAt = (list: Key, id: string | null, q: string) =>
    go({ page: "catalog", list, ...(id ? { id } : {}), ...(q.trim() ? { q } : {}) }, { replace: true });
  const setKey = (k: Key) => {
    const moved = placeOfList(k) !== placeOfList(keyRef.current);
    setKeyHere(k); keyRef.current = k;
    if (!editor) readerAt(k, null, searchSays.current);
    // Admin: the address follows the list shown, in place (no new step of the history; the page and
    // its one draft stay); going to a problem of the other place moves to that place's menu entry too
    else go({ page: "admin", section: "lists", ...(moved ? { place: placeOfList(k) } : {}), list: k }, { replace: true });
  };
  const setSelected = (id: string | null) => {
    setSelectedHere(id); selectedRef.current = id;
    // the address names the entry shown, so that a link or a reload shows it again
    if (editor) go({ page: "admin", section: "lists", list: keyRef.current, ...(id ? { id } : {}) }, { replace: true });
    else readerAt(keyRef.current, id, searchSays.current);
  };
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [q, setQHere] = useState(editor ? "" : routeQ ?? "");
  const searchSays = useRef(q);
  const setQ = (v: string) => {
    setQHere(v); searchSays.current = v;
    if (!editor && (routeQ ?? "") !== v) readerAt(keyRef.current, selectedRef.current, v);
  };
  // an address with a search: the box follows it; an address of another entry of the same list without
  // one: the search stays with the list (searchStays) and is put back into the address, in place
  // the address wins: with a search the box shows it, without one the box is empty (nothing remembered is written back)
  useEffect(() => {
    if (editor) return;
    const want = routeQ ?? "";
    if (want !== searchSays.current) { setQHere(want); searchSays.current = want; }
  }, [routeQ, routeId, routeList]); // eslint-disable-line react-hooks/exhaustive-deps
  const typingAny = useTyping(".cat-detail");
  // the list of what is to fix never moves the form: it waits while a field is typed in, and while a
  // press is under way (leaving the field must not shrink it under the pointer)
  const pressing = usePressing();
  const issues = validateCatalog(clean);
  const issuesShown = useRef(issues);
  if (!typingAny && !pressing) issuesShown.current = issues;
  /** A problem of the lists in words, naming its list and entry (`issueText`). */
  const issueWords = (i: Issue) => issueText(i, "lists", clean);
  // the bar with Save and Discard sticks to the bottom while there are changes: messages go above it
  const saveBar = useRef<HTMLDivElement>(null);
  // who belongs to which team, platform and practice: everyone may read it
  const [members, setMembers] = useState<Membership[] | null>(null);
  const [membersError, setMembersError] = useState("");
  const reloadMembers = useCallback(() => { loadMembers().then((m) => { setMembers(m); setMembersError(""); }, (e) => setMembersError(e.message)); }, []);
  useEffect(reloadMembers, [reloadMembers]);
  // what drafts use of the lists (working drafts, and drafts the person may not see): the server
  // refuses to remove those, so the page says it first; read again after every save
  const [draftUses, setDraftUses] = useState<DraftUses>({});
  useEffect(() => { if (editor) loadDraftUses().then(setDraftUses, () => setDraftUses({})); }, [editor, version]);

  const kind = KINDS[key];
  // how many entries of a list are the person's own (teams, platforms, practices)
  const yoursIn = (k: Key) => (GROUP_OF[k] ? ((draft[k] ?? []) as Row[]).filter((r) => groupRank(perms, GROUP_OF[k]!, r.id)).length : 0);
  const rows = (draft[key] ?? []) as Row[];
  const perms = usePerms();
  const group = GROUP_OF[key];
  const mine = (id: string) => !!group && !!groupRank(perms, group, id);
  // the person's own groups first, then by name; tiers and environments keep their order
  const teamName = (id?: string) => (id ? draft.teams.find((t) => t.id === id)?.name ?? id : "");
  const found = rows.filter((r) => (key === "services"
    ? `${r.name} ${(r.alsoCalled ?? []).join(" ")} ${r.summary ?? ""} ${teamName(r.team)} ${plainOfHtml(r.description)}`
    : `${r.name} ${(r.alsoCalled ?? []).join(" ")} ${r.contact ?? ""} ${summaryLine(r)} ${r.description ?? ""} ${r.url ?? ""}`).toLowerCase().includes(q.toLowerCase()));
  const sorted = ORDERED.includes(key) ? found : ownFirst(found, mine);
  // while a field of the entry is typed in, the list keeps its order (the entry does not jump as its
  // name changes) and the list of problems above stays as it was: nothing moves under the person's
  // typing; both follow when the field is left. The field's own mark still comes and goes at once.
  const typing = typingAny || pressing;
  const order = useRef<string[]>([]);
  if (!typing) order.current = sorted.map((r) => r.id);
  const shown = typing ? [...sorted].sort((a, b) => rank(order.current, a.id) - rank(order.current, b.id)) : sorted;
  // readers: the teams under their domain, tribe and pillar, when the lists have pillars
  const sections = !editor && key === "teams" && (draft.pillars ?? []).length > 0 ? teamSections(draft, shown) : null;
  const first = sections ? sections[0]?.groups[0]?.teams[0] as Row | undefined : shown[0];
  // an entry the address names that is not in the list (never was, was removed, a typo) is said, with
  // the list, and nothing is chosen in its place; one this page added, taken back by Undo, returns
  // to the entry shown before the add
  const missing = !adding && !!selected && !rows.some((r) => r.id === selected);
  const current = adding ? undefined : selected ? rows.find((r) => r.id === selected) : first;
  const addedHere = useRef(new Map<string, string | null>());
  useEffect(() => {
    if (!missing || !selected || !addedHere.current.has(selected)) return;
    const before = addedHere.current.get(selected) ?? null;
    setSelected(before && rows.some((r) => r.id === before) ? before : first?.id ?? null);
  }, [missing, selected]); // eslint-disable-line react-hooks/exhaustive-deps
  // standards before patterns (KIND_ORDER), as wherever the two stand side by side
  const allUses = current ? sortByKind(usesOf(key, current.id, docs)) : [];
  // a never-published document is a draft as much as unpublished changes are: counted and marked so
  const uses = allUses.filter((u) => !unpublished(u.process));
  const neverPublished = allUses.filter((u) => unpublished(u.process));
  const drafted = current ? draftUses[`${key}/${current.id}`] : undefined;
  const draftCount = neverPublished.length + (drafted?.by.length ?? 0) + (drafted?.hidden ?? 0);
  // what uses it in words, for its heading and for why it cannot go: "1 pattern and 1 draft"
  const usedWords = [countOf(uses), draftCount ? `${draftCount} ${draftCount === 1 ? "draft" : "drafts"}` : ""].filter(Boolean).join(" and ");
  // used only by published versions whose working drafts (which the person may see) no longer use it:
  // publishing those changes frees it
  const publishFirst = uses.length > 0 && !draftCount && uses.every((u) => (drafted?.dropped ?? []).some((x) => x.id === u.process.id && x.kind === ("requirements" in u.process ? "standard" : "process")));
  // only drafts the person cannot see: nothing they can change themselves
  const onlyHidden = !!drafted?.hidden && draftCount === drafted.hidden && !uses.length;
  // the teams of a tribe, the tribes of a domain, as the lists now have them
  const inner = INNER[key];
  const innerOf = (id: string) => (inner ? ((draft[inner.of] ?? []) as Row[]).filter((r) => r[inner.field] === id).sort((a, b) => compareNames(a.name, b.name)) : []);
  const grouped = current ? innerOf(current.id) : [];
  // people who are still members: the server refuses to remove an entry that roles point to
  const stillMembers = current && GROUP_OF[key] && members ? membersOf(members, GROUP_OF[key]!, current.id).length + membersOf(members, GROUP_OF[key]!, current.id, "member").length : 0;
  // the services a team performs: the server refuses to remove a team that still performs one
  const performs = current && key === "teams" ? ((draft.services ?? []) as Row[]).filter((s) => s.team === current.id) : [];
  // two entries with the same id: removing one leaves everything that uses the id with the other
  const twin = !!current && rows.filter((r) => r.id === current.id).length > 1;
  const isNew = (id: string) => !((catalog[key] ?? []) as Row[]).some((r) => r.id === id);

  const setRows = (next: Row[]) => setDraft({ ...draft, [key]: next });
  const upd = (patch: Partial<Row>) => current && setRows(rows.map((r) => (r === current ? { ...r, ...patch } : r)));
  const move = (dir: -1 | 1) => {
    if (!current) return;
    const i = rows.findIndex((r) => r.id === current.id), j = i + dir;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j], next[i]];
    setRows(next);
  };
  const newId = uniqueId(slugify(newName) || "new", rows.map((r) => r.id));
  // in a list whose names tell its entries apart (services, architectures), a name that is taken is
  // said while it is typed, and nothing is added from it (its id would be made from the clash)
  const takenBy = UNIQUE_NAMES.includes(key) ? rows.find((r) => r.name?.trim().toLowerCase() === newName.trim().toLowerCase() && newName.trim()) : undefined;
  const takenWhy = takenBy ? `There is already ${aWord(kind.noun)} called “${takenBy.name.trim()}”. Give this one another name.` : "";
  const add = () => {
    if (!slugify(newName) || takenBy) return;
    setRows([...rows, { id: newId, name: newName.trim() }]);
    addedHere.current.set(newId, selected ?? current?.id ?? null);
    setSelected(newId); setAdding(false); setNewName(""); setQ("");
    // the new entry's Name takes the keyboard (the box it was typed in is gone)
    focusSoon(() => document.querySelector<HTMLElement>('.cat-detail [data-field="name"]'), { unlessMoved: true });
    announce(`${newName.trim()} added. Fill in its details below.`);
  };
  const switchTo = (k: Key) => { setKey(k); setSelected(null); setAdding(false); setQ(""); };
  // Removing an entry says so, with Undo (it puts the entry back where it was, whatever was changed
  // since); the selection moves to its neighbour, which stays in view.
  const latest = useRef(draft);
  latest.current = draft;
  const remove = (entry: Row) => {
    // only this entry: another one with the same id (lists imported with a mistake) stays
    const list = key, at = rows.includes(entry) ? rows.indexOf(entry) : rows.findIndex((r) => r.id === entry.id);
    const next = rows.filter((_, i) => i !== at);
    setRows(next);
    setSelected(next[Math.min(at, next.length - 1)]?.id ?? null);
    // the keyboard goes to the entry now shown in the list, never onto the next entry's Remove
    focusSoon(() => listBox.current?.querySelector<HTMLElement>(".cat-item.on") ?? listBox.current?.querySelector<HTMLElement>(".cat-list-bar input"));
    removedFresh.current = true;
    removedNotes.current.push(notify.info(entry.name?.trim() ? `${entry.name.trim()} removed` : `The new ${KINDS[list].noun}, not yet named, removed`, {
      label: "Undo",
      run: () => {
        const now = latest.current, have = (now[list] ?? []) as Row[];
        if (have.some((r) => r.id === entry.id)) return;
        setDraft({ ...now, [list]: [...have.slice(0, at), entry, ...have.slice(at)] });
        setKey(list); setSelected(entry.id); setAdding(false);
      },
    }, "It is gone for everyone once the lists are saved."));
  };
  // Each problem leads to its place: that list's tab, that entry, the keyboard on the field. The
  // fields of the entry shown are marked as on the editing screen (`useFieldMarks`).
  const detailBox = useRef<HTMLElement>(null);
  const fieldOf = (i: Issue, box: HTMLElement): HTMLElement | null => {
    for (const sel of listIssueField(i.path, i.message)) { const el = box.querySelector<HTMLElement>(sel); if (el && el.getClientRects().length) return el; }
    return null;
  };
  const issueEntry = (i: Issue) => {
    const { list, index } = listIssuePlace(i.path);
    const entry = list && index !== undefined ? ((clean[list] ?? []) as Row[])[index] : undefined;
    return list && entry ? { list, entry } : undefined;
  };
  const shownIssues = adding || !current ? [] : issues.filter((i) => { const at = issueEntry(i); return at?.list === key && at.entry.id === current.id; });
  useFieldMarks(shownIssues, { box: () => detailBox.current, find: fieldOf, text: issueWords });
  const pickIssue = (i: Issue) => {
    const at = issueEntry(i);
    if (!at) return;
    setKey(at.list); setSelected(at.entry.id); setAdding(false); setQ("");
    focusWhenShown(() => (detailBox.current ? fieldOf(i, detailBox.current) : null));
  };

  // "2 to fix" on the save bar: to the list of what stops saving, its first entry focused
  const showIssues = () => {
    const box = document.querySelector<HTMLElement>(".cat-issues");
    if (!box) return;
    box.scrollIntoView({ block: "start" });
    box.querySelector<HTMLElement>("button, a")?.focus({ preventScroll: true });
  };

  // the chosen entry is kept in view in the list (after adding, removing or Undo)
  const listBox = useRef<HTMLElement>(null);
  useEffect(() => {
    listBox.current?.querySelector<HTMLElement>(".cat-item.on")?.scrollIntoView({ block: "nearest" });
  }, [current?.id, key]);
  /** One entry in the list on the left. */
  const row = (r: Row, at: number) => {
    const used = usesOf(key, r.id, docs);
    // the drafts that use it count too, as under "Used by" (and as the server's refusal to remove it)
    const elsewhere = draftUses[`${key}/${r.id}`];
    const n = inner ? innerOf(r.id).length : used.length + (elsewhere ? elsewhere.by.length + elsewhere.hidden : 0);
    const rank = rows.findIndex((x) => x.id === r.id);
    // a team that performs services is in use, also when no pattern or standard names it
    const performsN = key === "teams" ? (draft.services ?? []).filter((x) => x.team === r.id).length : 0;
    const performsWords = performsN ? `Performs ${performsN} ${performsN === 1 ? "service" : "services"}` : "";
    return (
      // a second entry with the same id (lists imported with a mistake) is still its own row
      <li key={shown.findIndex((x) => x.id === r.id) === at ? r.id : `${r.id}/${at}`}>
        {/* its name is the entry's name (a new one says so apart); what it is and how much uses it are its
            description, the number in words; the entry shown is the current one */}
        <button className={`cat-item ${current === r ? "on" : ""}`} aria-current={current === r ? "true" : undefined}
          aria-label={`${r.name || "Unnamed"}${isNew(r.id) ? ", new" : ""}`} aria-describedby={`${rowId}-${at}-what ${rowId}-${at}-n`}
          onClick={() => { setSelected(r.id); setAdding(false); }}>
          <span aria-hidden="true" className="cat-item-pic"><EntryIcon icon={WITH_ICON.includes(key) ? r.icon : undefined} size={32}
            fallback={key === "paths" ? <span className="cat-avatar path-avatar" data-symbol={r.symbol ?? "none"}><PathSymbolIcon symbol={r.symbol} size={18} /></span>
              : key === "services" ? <span className="cat-avatar service"><ConciergeBell size={16} aria-hidden="true" /></span>
              : <span className="cat-avatar">{ORDERED.includes(key) ? rank + (key === "tiers" ? 0 : 1) : r.name.slice(0, 1).toUpperCase()}</span>} /></span>
          <span className="cat-item-text">
            <span className="cat-item-line">
              <strong>{r.name || "Unnamed"}{isNew(r.id) && <i>new</i>}</strong>
              {group && !isNew(r.id) && <RankMark rank={groupRank(perms, group, r.id)} />}
            </span>
            <em id={`${rowId}-${at}-what`}>{key === "services" ? r.summary || "No summary yet" : summaryLine(r)}</em>
            {performsWords && <em className="cat-performs" aria-hidden="true">{performsWords}</em>}
          </span>
          {(n > 0 || !performsN) && <span className={`cat-uses ${n ? "" : "none"}`} aria-hidden="true">{n}</span>}
          <span className="sr-only" id={`${rowId}-${at}-n`}>{inner ? (n ? `${n} ${n === 1 ? inner.noun : inner.many} in it` : `No ${inner.many} in it`)
            : key === "services" ? (n ? `Requested by ${n === 1 ? "1 pattern" : `${n} patterns`}, drafts included` : "Not requested by any pattern")
            : [n ? `Used ${n === 1 ? "once" : `${n} times`}, drafts included` : performsN ? "" : "Not used", performsWords].filter(Boolean).join(", ")}</span>
        </button>
      </li>
    );
  };
  // the tabs shown, in order across their groups: an optional list without entries only in Admin
  const shownKeys = GROUPS[place].flatMap((g) => g.keys).filter((k) => editor || !OPTIONAL.includes(k) || (draft[k] ?? []).length > 0 || k === key);
  const tabRefs = useRef<Partial<Record<Key, HTMLButtonElement | null>>>({});

  // the other names of a path, an architecture or a service, separated by commas
  const otherNamesField = current && WITH_OTHER_NAMES.includes(key) && (
    <Field label="Also called" hint={key === "paths" ? "Other names people use for it, separated by commas, e.g. golden path. Searching for one finds what is for this path."
      : key === "services" ? "Other names people use for it, separated by commas, e.g. DNS change. Searching for one finds the service and the patterns that request it."
      : "Other names people use for it, separated by commas, e.g. EDA. Searching for one finds what is tagged with this architecture."}>
      <input data-field="alsoCalled" value={(current.alsoCalled ?? []).join(", ")} placeholder={key === "paths" ? "e.g. golden path" : key === "services" ? "e.g. DNS change" : "e.g. EDA"}
        onChange={(e) => { const names = e.target.value.split(",").map((t) => t.trimStart()); upd({ alsoCalled: names.some((t) => t.trim()) ? names : undefined }); }} />
    </Field>
  );

  return (
    <div className={editor ? "catalog-page" : "page catalog-page"}>
      {!editor && (
        <div className="head-row">
          <div className="head-text">
            <h1>{PLACE_HEAD[place].title}</h1>
            <p className="lead">{PLACE_HEAD[place].lead}</p>
          </div>
        </div>
      )}

      {/* one set of tabs for the keyboard: one Tab stop, the arrows through all of them (`tabAfterKey`);
          a place of one list (Services) has none */}
      {GROUPS[place].flatMap((g) => g.keys).length > 1 && <div className="cat-kinds-groups" role="group" aria-label={`Lists of ${PLACE_HEAD[place].title.toLowerCase()}`} onKeyDown={(e) => {
        const to = tabAfterKey(shownKeys, key, e.key);
        if (!to) return;
        e.preventDefault();
        if (to !== key) switchTo(to);
        tabRefs.current[to]?.focus();
      }}>
        {GROUPS[place].map((g) => {
          const keys = g.keys.filter((k) => shownKeys.includes(k));
          return keys.length > 0 && (
            <ListTabs key={g.id} id={g.id} name={g.name} chosen={key}>
              {keys.map((k) => {
                const K = KINDS[k];
                return (
                  <button key={k} ref={(el) => { tabRefs.current[k] = el; }} role="tab" id={`cat-tab-${k}`} aria-controls="cat-panel" aria-selected={key === k} tabIndex={key === k ? 0 : -1} className={`tab ${key === k ? "on" : ""}`} title={K.blurb} onClick={() => switchTo(k)}>
                    {K.title}<span className="tab-count">{(draft[k] ?? []).length}</span>
                    {!editor && yoursIn(k) > 0 && <span className="tab-yours">{yoursIn(k)} yours</span>}
                  </button>
                );
              })}
            </ListTabs>
          );
        })}
      </div>}
      <div ref={saveBar} className={`cat-toolbar ${editor ? "with-save" : ""} ${editor && dirty ? "dirty" : ""}`}>
        {/* a place of one list has its heading's lead only: the list's own words would say it again */}
        <p className="cat-blurb">{GROUPS[place].flatMap((g) => g.keys).length > 1 ? kind.blurb : ""}</p>
        {/* the lists are saved together: Undo, Redo and Save stay in view above the list and the details */}
        {editor && (
          <div className="cat-save">
            {dirty && <span className="cat-save-text" role="status"><b>Unsaved changes</b> to the lists</span>}
            <SaveBar d={d} editor blocked={viewOnly || (hasErrors(issues) ? "Fix the problems first" : undefined)}
              toFix={hasErrors(issues) ? { count: Math.max(1, issuesShown.current.filter((i) => i.level === "error").length), onShow: showIssues } : undefined}
              onSaved={() => notify.info(`Saved. Everyone sees the change${place === "services" ? " on Services" : ""} now.`, undefined, undefined, "lists-save")}
              onStepped={(dir, before, after) => {
                // Undo and Redo bring the entry they touched into view in its place, and say what they did
                const st = listsStep(dir, before, after);
                if (!st) { announce(steppedMessage(dir)); return; }
                // an add taken back returns to the entry that was shown before the add
                const back = st.gone && addedHere.current.has(st.gone) ? addedHere.current.get(st.gone) ?? null : null;
                const to = back && ((after[st.list] ?? []) as Row[]).some((r) => r.id === back) ? back : st.id;
                if ((Object.keys(KINDS) as Key[]).includes(st.list as Key) && to) { setKey(st.list as Key); setSelected(to); setAdding(false); }
                announce(st.sentence);
              }} />
          </div>
        )}
      </div>

      {/* what stops saving, each by the entry's name; readers cannot change it, so it is not theirs to see */}
      {editor && issuesShown.current.length > 0 && (
        <section className="issues-panel cat-issues" aria-labelledby="cat-issues-head">
          <h2 id="cat-issues-head" className="cat-issues-head"><CircleAlert size={16} aria-hidden="true" />{checkerSummary(issuesShown.current).text}<span>The lists can be saved once {issuesShown.current.length === 1 ? "it is" : "these are"} fixed. Press one to go to it.</span></h2>
          <IssueList issues={issuesShown.current} text={issueWords} onPick={pickIssue} pickTitle="Go to it" label="What is to fix in the lists" />
        </section>
      )}

      {/* the panel of the chosen list's tab (a place of one list has no tabs) */}
      <div className="cat-split" id="cat-panel" {...(GROUPS[place].flatMap((g) => g.keys).length > 1 ? { role: "tabpanel", "aria-labelledby": `cat-tab-${key}` } : {})}>
        <section className="cat-list" ref={listBox}>
          <div className="cat-list-bar">
            <div className="search"><Search size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${kind.title.toLowerCase()}`} aria-label={`Search ${kind.title.toLowerCase()}`} /></div>
            {editor && <button className="btn" {...whileViewing(viewOnly).props} onClick={() => { setAdding(true); setNewName(""); }}><Plus size={16} />New {kind.noun}</button>}
          </div>
          {/* what the number beside each entry is, in words a finger can read (no title to point at) */}
          {/* with no entries there is no number to explain */}
          {rows.length > 0 && <p className="cat-list-note">{inner ? `The number is how many ${inner.many} are in each.`
            : key === "services" ? "The number is how many patterns request each, drafts included."
            : key === "tools" ? "The number is how many patterns have steps done in each, drafts included."
            : "The number is how many standards and patterns use each, drafts included."}</p>}
          {sections ? (
            <div className="cat-sections">
              {sections.map((sec, i) => (
                <section key={typeof sec.heading === "string" ? sec.heading : sec.heading.id} className="cat-section" aria-labelledby={`cat-sec-${i}`}>
                  {/* a domain, or what is in none ("Not in a domain", "Not in a tribe", "Not in a pillar"), is a
                      heading of its own; under it one line per pillar, with its tribe before it: two levels
                      of headings, so that three levels of grouping stay calm in a narrow column */}
                  <h2 id={`cat-sec-${i}`} className="cat-section-domain">{typeof sec.heading !== "string"
                    ? <><a href={href({ page: "domain", id: sec.heading.id })}>{sec.heading.name}</a><span className="sr-only"> (domain)</span></>
                    : SECTION_WORDS[sec.heading]}</h2>
                  {sec.groups.map((g, j) => (
                    <div key={g.pillar?.id ?? "-"} className="cat-section-tribe">
                      {g.pillar && (
                        <h3 id={`cat-sec-${i}-${j}`} className="cat-section-name">
                          {g.tribe && <><a className="cat-section-up" href={href({ page: "tribe", id: g.tribe.id })}>{g.tribe.name}</a><span className="sr-only"> (tribe)</span><span className="cat-section-sep" aria-hidden="true"> › </span></>}
                          <a href={href({ page: "pillar", id: g.pillar.id })}>{g.pillar.name}</a><span className="sr-only"> (pillar)</span>
                        </h3>
                      )}
                      <ul>{g.teams.map((r) => row(r as Row, shown.indexOf(r as Row)))}</ul>
                    </div>
                  ))}
                </section>
              ))}
              {shown.length === 0 && <p className="cat-empty">Nothing matches your search.</p>}
            </div>
          ) : (
          <ul>
            {shown.map((r, at) => row(r, at))}
            {shown.length === 0 && <li className="cat-empty">{rows.length ? "Nothing matches your search." : `No ${kind.title.toLowerCase()} yet.`}</li>}
          </ul>
          )}
        </section>

        <section className="cat-detail" ref={detailBox}>
          {adding && (
            <div className="cat-new">
              <span className="cat-avatar big"><Plus size={22} /></span>
              <h2>New {kind.noun}</h2>
              <p className="muted">Give it the name people already use. You can add the details afterwards.</p>
              <Field label="Name">
                <input autoFocus value={newName} maxLength={key === "services" ? 80 : 40} placeholder={`e.g. ${key === "services" ? "DNS record change" : key === "teams" ? "Cloud Platform team" : key === "pillars" ? "Compute" : key === "tribes" ? "Cloud" : key === "domains" ? "Platforms and infrastructure" : key === "practices" ? "Cyber security" : key === "platforms" ? "Google Cloud" : key === "categories" ? "Cloud" : key === "tools" ? "ServiceNow" : key === "tiers" ? "Tier 4" : key === "paths" ? "Lift and shift" : key === "patterns" ? "Event-driven" : key === "environments" ? "Pre-production" : "Rust"}`}
                  onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()}
                  aria-invalid={takenBy ? true : undefined} aria-describedby={takenBy ? "cat-new-taken" : undefined} />
              </Field>
              {takenBy && <p className="field-error" id="cat-new-taken">{takenWhy}</p>}
              <p className="muted small">Id: <code>{slugify(newName) ? newId : "…"}</code>. It is made from the name and never changes, even if you rename.</p>
              <div className="btn-row">
                {/* the one main button of the view: Save changes, once there is something to save */}
                <button className={`btn ${dirty ? "" : "primary"}`} disabled={!slugify(newName)} {...unavailable(takenWhy, "cat-new-taken").props} onClick={add}><Plus size={16} />Add {kind.noun}</button>
                <button className="btn ghost" onClick={() => setAdding(false)}>Cancel</button>
              </div>
            </div>
          )}

          {missing && !addedHere.current.has(selected!) && (
            <Alert tone="info" className="cat-missing" title={`This ${kind.noun} is no longer in the list.`}>
              It may have been removed or renamed. Choose one from the list.
            </Alert>
          )}
          {!adding && current && (
            <>
              <header className="cat-detail-head">
                <EntryIcon icon={WITH_ICON.includes(key) ? current.icon : undefined} size={56}
                  fallback={key === "paths" ? <span className="cat-avatar big path-avatar" data-symbol={current.symbol ?? "none"}><PathSymbolIcon symbol={current.symbol} size={28} /></span>
                    : key === "services" ? <span className="cat-avatar big service"><ConciergeBell size={26} aria-hidden="true" /></span>
                    : <span className="cat-avatar big">{ORDERED.includes(key) ? rows.findIndex((x) => x.id === current.id) + (key === "tiers" ? 0 : 1) : current.name.slice(0, 1).toUpperCase()}</span>} />
                <div>
                  <span className={`eyebrow ${key === "services" ? "service" : ""}`.trim()}>{kind.noun}</span>
                  <h2>{group && !isNew(current.id) ? <a className="group-link" href={href({ page: "group", kind: group, id: current.id })}>{current.name || "Unnamed"}</a>
                    : inner && !isNew(current.id) ? <a className="group-link" href={href({ page: KIND_OF_LIST[key as GroupingList], id: current.id })}>{current.name || "Unnamed"}</a>
                    : current.name || "Unnamed"}</h2>
                  {key === "services" && !isNew(current.id) && <a className="cat-readers small" href={href({ page: "service", id: current.id })}>See it as readers do<ArrowUpRight size={13} aria-hidden="true" /></a>}
                  {group && !isNew(current.id) && <RankMark rank={groupRank(perms, group, current.id)} className="cat-rank" />}
                  {editor && <p className="cat-id">Id <code>{current.id}</code></p>}
                </div>
                {editor && ORDERED.includes(key) && (
                  <div className="cat-order">
                    <button className="icon-btn" title={viewOnly ? undefined : "Move up"} aria-label="Move up" onClick={() => move(-1)} disabled={!viewOnly && rows[0]?.id === current.id} {...whileViewing(viewOnly).props}><ArrowUp size={16} /></button>
                    <button className="icon-btn" title={viewOnly ? undefined : "Move down"} aria-label="Move down" onClick={() => move(1)} disabled={!viewOnly && rows[rows.length - 1]?.id === current.id} {...whileViewing(viewOnly).props}><ArrowDown size={16} /></button>
                  </div>
                )}
              </header>

              {editor ? (
                // viewing as somebody else: every field shows, none takes a change, and says why
                <fieldset className="form cat-form" {...whileViewing(viewOnly).props}>
                  {viewOnly && <p className="muted small cat-viewonly">{viewOnly}</p>}
                  <Field label="Name"><input data-field="name" value={current.name} maxLength={key === "services" ? 80 : 40} onChange={(e) => upd({ name: e.target.value })} /></Field>
                  {/* a service's other names right under its name: they are found as its name is */}
                  {key === "services" && otherNamesField}
                  {key === "services" && <ServiceFields key={current.id} value={current} teams={teamChoices(draft)} onChange={upd} blocked={viewOnly || undefined} />}
                  {WITH_ICON.includes(key) && <IconField key={current.id} icon={current.icon} name={current.name} onChange={(icon) => upd({ icon })} />}
                  {WITH_OTHER_NAMES.includes(key) && key !== "services" && otherNamesField}
                  {key === "paths" && <SymbolField value={current.symbol} onChange={(symbol) => upd({ symbol })} />}
                  {key === "teams" && ((draft.pillars ?? []).length > 0 || !!current.pillar) && (
                    <Field label="Pillar" hint="The group of teams it is part of, if any">
                      <GroupChoice field="pillar" value={current.pillar} options={(draft.pillars ?? []) as Row[]} none="No pillar" onChange={(pillar) => upd({ pillar })} />
                    </Field>
                  )}
                  {key === "pillars" && (
                    <Field label="Tribe" hint="The group of pillars it is part of, if any">
                      <GroupChoice field="tribe" value={current.tribe} options={(draft.tribes ?? []) as Row[]} none="No tribe" onChange={(tribe) => upd({ tribe })} />
                    </Field>
                  )}
                  {key === "tribes" && (
                    <Field label="Domain" hint="The group of tribes it is part of, if any">
                      <GroupChoice field="domain" value={current.domain} options={(draft.domains ?? []) as Row[]} none="No domain" onChange={(domain) => upd({ domain })} />
                    </Field>
                  )}
                  {group && <ContactFields key={`${key}/${current.id}`} kind={group} idPrefix={`lists-${group}`} value={{ description: current.description, contact: current.contact, contacts: current.contacts }}
                    onChange={(v) => upd({ description: v.description, contact: v.contact, contacts: v.contacts })} />}
                  {!group && kind.fields.map((f) => (
                    <Field key={f.field} label={f.label}>
                      {f.long
                        ? <textarea data-field={f.field} rows={2} maxLength={f.max ?? 200} value={current[f.field] ?? ""} placeholder={f.placeholder} onChange={(e) => upd({ [f.field]: e.target.value })} />
                        : <input data-field={f.field} value={current[f.field] ?? ""} placeholder={f.placeholder} onChange={(e) => upd({ [f.field]: e.target.value })} />}
                    </Field>
                  ))}
                </fieldset>
              ) : group ? (
                <div className="cat-group-facts">
                  {key === "teams" && partOf(draft, current).length > 0 && <p className="cat-part-of"><PartOf pieces={partOf(draft, current)} /></p>}
                  {current.description?.trim() ? <p className="cat-group-description">{current.description}</p> : null}
                  <ContactList entry={current} name={current.name} empty="Nothing is known yet about how to reach them." />
                  <a className="btn cat-open-page" href={href({ page: "group", kind: group, id: current.id })}>Open the page of {current.name}<ArrowRight size={15} aria-hidden="true" /></a>
                </div>
              ) : (
                <dl className="cat-facts">
                  {key === "paths" && (
                    <div>
                      <dt>How it is marked</dt>
                      <dd><PathMark entry={current} named size="md" /></dd>
                    </div>
                  )}
                  {WITH_OTHER_NAMES.includes(key) && otherNames(current).length > 0 && (
                    <div>
                      <dt>Also called</dt>
                      <dd>{otherNames(current).join(", ")}</dd>
                    </div>
                  )}
                  {key === "pillars" && (
                    <div>
                      <dt>Tribe</dt>
                      <dd>{(() => { const t = ((draft.tribes ?? []) as Row[]).find((x) => x.id === current.tribe); return t ? <a href={href({ page: "tribe", id: t.id })}>{t.name}</a> : "Not in a tribe"; })()}</dd>
                    </div>
                  )}
                  {key === "tribes" && (
                    <div>
                      <dt>Domain</dt>
                      <dd>{(() => { const d = ((draft.domains ?? []) as Row[]).find((x) => x.id === current.domain); return d ? <a href={href({ page: "domain", id: d.id })}>{d.name}</a> : "Not in a domain"; })()}</dd>
                    </div>
                  )}
                  {kind.fields.map((f) => current[f.field] && (
                    <div key={f.field}>
                      <dt>{f.label}</dt>
                      <dd>{f.field === "url"
                        ? <a className="btn link-btn" href={current.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} />Open {current.name}</a>
                        : current[f.field]}</dd>
                    </div>
                  ))}
                  {kind.fields.every((f) => !current[f.field]) && key !== "tribes" && key !== "pillars" && <p className="muted">No details have been added yet.</p>}
                </dl>
              )}
              {!editor && inner && <div><a className="btn cat-open-page" href={href({ page: KIND_OF_LIST[key as GroupingList], id: current.id })}>Open the page of {current.name}<ArrowRight size={15} aria-hidden="true" /></a></div>}
              {key === "patterns" && (catalog.patterns ?? []).some((p) => p.id === current.id) && <div><a className="btn cat-open-page" href={href({ page: "architecture", id: current.id })}>Open the page of {current.name}<ArrowRight size={15} aria-hidden="true" /></a></div>}

              {inner ? (
                <div className="cat-usage cat-inner">
                  <h3>{grouped.length ? `${grouped.length} ${grouped.length === 1 ? inner.noun : inner.many} in this ${kind.noun}` : `No ${inner.many} in this ${kind.noun} yet`}</h3>
                  <ul>
                    {grouped.map((r) => (
                      <li key={r.id}>
                        {!editor
                          ? <a href={inner.of === "teams" ? href({ page: "group", kind: "team", id: r.id }) : href({ page: KIND_OF_LIST[inner.of], id: r.id })}><strong>{r.name || "Unnamed"}</strong><ArrowUpRight size={14} aria-hidden="true" /></a>
                          : <button type="button" onClick={() => { setKey(inner.of); setSelected(r.id); }}><strong>{r.name || "Unnamed"}</strong><ArrowUpRight size={14} aria-hidden="true" /></button>}
                      </li>
                    ))}
                  </ul>
                  {editor && <p className="muted small">{inner.of === "teams" ? "A team is put in a pillar under Teams, in its own details." : inner.of === "pillars" ? "A pillar is put in a tribe under Pillars, in its own details." : "A tribe is put in a domain under Tribes, in its own details."}</p>}
                </div>
              ) : (
              <div className="cat-usage">
                <h3>Used by {usedWords || (performs.length ? "no pattern or standard" : "nothing yet")}</h3>
                <ul>
                  {/* one kind of row for all: published ones, then drafts, marked "never published" or
                      "unpublished changes" (a published one whose changes are not), each opening where the person may open it */}
                  {[...uses, ...neverPublished].map((u) => (
                    <li key={("requirements" in u.process ? "s/" : "p/") + u.process.id}>
                      <button onClick={() => go("requirements" in u.process ? { page: "standard", id: u.process.id, tab: "doc" } : { page: "process", id: u.process.id, tab: "flow" })}>
                        <strong>{u.process.title}</strong>{unpublished(u.process) && <span className="cat-not-published">never published</span>}{!SAME_HOW.includes(key) && <em>{u.how}</em>}<ArrowUpRight size={14} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                  {drafted?.open.map((o) => (
                    <li key={`draft/${o.kind}/${o.id}`}>
                      <a href={href({ page: o.kind === "process" ? "edit-process" : "edit-standard", id: o.id })}>
                        <strong>{o.title}</strong><span className="cat-not-published">unpublished changes</span><em>on the editing screen</em><ArrowUpRight size={14} aria-hidden="true" />
                      </a>
                    </li>
                  ))}
                  {!!drafted?.hidden && <li><span className="cat-usage-row"><strong>{drafted.hidden === 1 ? "A draft you cannot see" : `${drafted.hidden} drafts you cannot see`}</strong><span className="cat-not-published">not published</span></span></li>}
                </ul>
                {/* a team that performs services: they are named, each leading to it under Services (the same draft) */}
                {performs.length > 0 && (
                  <>
                    <h3>Performs {performs.length} service{performs.length === 1 ? "" : "s"}</h3>
                    <ul className="cat-performs">
                      {performs.map((sv) => (
                        <li key={sv.id}>
                          <button type="button" onClick={() => { setKey("services"); setSelected(sv.id); setAdding(false); setQ(""); }}>
                            <strong>{sv.name || "Unnamed"}</strong><em>under Services</em><ArrowUpRight size={14} aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
              )}

              {/* who belongs to the team, platform or practice: everyone sees it, admins change it where the lists are managed */}
              {group && (
                <div className="cat-people">
                  <GroupMembers kind={group} id={current.id} name={current.name} saved={!isNew(current.id)} manage={editor} members={members} membersError={membersError} onChanged={reloadMembers} />
                  {hasMembers(group) && <GroupMembers kind={group} id={current.id} name={current.name} rank="member" saved={!isNew(current.id)} manage={editor} members={members} membersError={membersError} onChanged={reloadMembers} />}
                </div>
              )}

              {editor && (
                <div className="cat-danger">
                  {/* named by what it removes; unavailable it stays reachable, its reason the line beside it */}
                  <button className="btn danger" {...(viewOnly ? whileViewing(viewOnly) : unavailable(!twin && (uses.length > 0 || draftCount > 0 || stillMembers > 0 || grouped.length > 0 || performs.length > 0) && "x", removeWhy)).props}
                    aria-label={current.name ? `Remove this ${kind.noun}: ${current.name}` : undefined}
                    onClick={() => { if (!viewOnly && (twin || !(uses.length > 0 || draftCount > 0 || stillMembers > 0 || grouped.length > 0 || performs.length > 0))) remove(current); }}>
                    <Trash2 size={15} />Remove this {kind.noun}
                  </button>
                  <span className="muted small" id={removeWhy}>{twin ? `Another ${kind.noun} has the same id: what uses it keeps the other one.` : inner && grouped.length ? groupedHint(grouped.length, inner, kind.noun)
                    : performs.length && !uses.length && !draftCount && !stillMembers ? performsHint(performs.length)
                    : publishFirst && !stillMembers ? `Still used by ${usedWords}: the published version still uses it; publish the change first, then it can be removed.`
                    : removeHint(usedWords, stillMembers, kind.noun, onlyHidden ? drafted!.hidden : 0)}</span>
                </div>
              )}
            </>
          )}
          {!adding && !current && <p className="muted cat-empty">Select {aWord(kind.noun)} on the left{editor ? `, or add a new one` : ""}.</p>}
        </section>
      </div>

      {editor && <BehindBanner d={d} meta={{ version, updatedAt: "", updatedBy: "", createdAt: "" }} noun="the lists" />}
      {editor && <ConflictDialog d={d} kind="catalog" id="catalog" noun="the lists" />}
    </div>
  );
}

/**
 * One group of the lists' tabs: its name, then its tabs in a row of their own (a tablist named by
 * the group). On a narrow screen the row scrolls sideways: the cut edge fades, the chosen tab is
 * brought into view.
 */
function ListTabs({ id, name, chosen, children }: { id: string; name: string; chosen: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useScrollFade(box);
  useEffect(() => {
    const el = box.current, on = el?.querySelector<HTMLElement>(".tab.on");
    if (!el || !on || el.scrollWidth <= el.clientWidth) return;
    el.scrollLeft = Math.max(0, on.offsetLeft - el.offsetLeft - (el.clientWidth - on.offsetWidth) / 2);
  }, [chosen]);
  return (
    <div className="cat-kinds-group" data-group={id}>
      <span className="sr-only" id={`cat-kinds-${id}`}>{name}</span>
      {/* tabIndex -1: a row that scrolls sideways is not a Tab stop of its own (the browser would make it one) */}
      <div className="fade-frame"><div ref={box} className="tabs cat-kinds" role="tablist" aria-labelledby={`cat-kinds-${id}`} tabIndex={-1}>{children}</div></div>
    </div>
  );
}

/** After "Start with the usual headings" (the button is gone): the keyboard in the first empty paragraph, ready to type. */
function typeUnderFirstHeading() {
  focusSoon(() => {
    const area = document.querySelector<HTMLElement>(".rich-edit-area");
    const p = area?.querySelector<HTMLElement>("p.is-empty, p:empty") ?? area?.querySelector<HTMLElement>("p");
    if (!area || !p) return null;
    area.focus();
    const range = document.createRange();
    range.setStart(p, 0); range.collapse(true);
    const sel = getSelection(); sel?.removeAllRanges(); sel?.addRange(range);
    return area;
  });
}

/**
 * The pillar of a team, the tribe of a pillar or the domain of a tribe: a choice of the list by name, "No pillar" (or "No
 * domain") first. One it names that is no longer in the list still shows, so that it can be changed.
 */
function GroupChoice({ field, value, options, none, onChange }: { field: "pillar" | "tribe" | "domain"; value?: string; options: Row[]; none: string; onChange: (id: string | undefined) => void }) {
  const sorted = [...options].sort((a, b) => compareNames(a.name, b.name));
  return (
    <select data-field={field} value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)}>
      <option value="">{none}</option>
      {sorted.map((o) => <option key={o.id} value={o.id}>{o.name || o.id}</option>)}
      {value && !options.some((o) => o.id === value) && <option value={value}>{value} (not in the list)</option>}
    </select>
  );
}

/** Why a pillar, tribe or domain cannot be removed yet: "Still the pillar of 2 teams. Take them out of it first, then it can be removed." */
function groupedHint(n: number, inner: { noun: string; many: string }, noun: string): string {
  return `Still the ${noun} of ${n} ${n === 1 ? inner.noun : inner.many}. Take ${n === 1 ? "it" : "them"} out of it first, then it can be removed.`;
}

/**
 * The picture of a path, chosen from the built-in ones (or none: a neutral signpost). One button
 * per picture; the chosen one is pressed.
 */
function SymbolField({ value, onChange }: { value?: PathSymbol; onChange: (symbol: PathSymbol | undefined) => void }) {
  const NONE = "None: a neutral signpost";
  const label = PATH_SYMBOLS.find((x) => x.symbol === value)?.label ?? NONE;
  // the caption under the row names the picture pointed at or focused, else the chosen one
  const [shown, setShown] = useState<string | null>(null);
  const choice = (symbol: PathSymbol | undefined, name: string) => (
    <button key={symbol ?? "none"} type="button" className="symbol-choice" data-symbol={symbol ?? "none"} aria-pressed={symbol ? value === symbol : !value} title={name} aria-label={name}
      onClick={() => onChange(symbol)} onMouseEnter={() => setShown(name)} onMouseLeave={() => setShown(null)} onFocus={() => setShown(name)} onBlur={() => setShown(null)}>
      <PathSymbolIcon symbol={symbol} size={22} />
    </button>
  );
  return (
    <div className="field" data-field="symbol">
      <span className="field-label">Picture{" "}<em aria-hidden="true">{label}</em></span>
      <div className="symbol-picker" role="group" aria-label="Picture">
        {PATH_SYMBOLS.map((x) => choice(x.symbol, x.label))}
        {choice(undefined, NONE)}
      </div>
      <p className="symbol-caption" aria-hidden="true">{shown ?? `Chosen: ${label}`}</p>
    </div>
  );
}

/** Why a team that performs services cannot be removed yet. */
function performsHint(n: number): string {
  return `Still performs ${n} service${n === 1 ? "" : "s"} (under Services). Give ${n === 1 ? "it" : "them"} another team first, then it can be removed.`;
}

/**
 * The fields of a service: what it is in a sentence or two, the team that performs it (chosen as
 * the owning team is), its request form and the words of its button, and its description, as
 * rich text (the editor is loaded only here).
 */
function ServiceFields({ value, teams, onChange, blocked }: { value: Row; teams: ReturnType<typeof teamChoices>; onChange: (patch: Partial<Row>) => void; blocked?: string }) {
  const named = value.name?.trim() ? `“${value.name.trim()}”` : "this service";
  return (
    <>
      <Field label="Summary" hint="One or two plain sentences: what people get. Shown on cards, in the box of a pattern and to AI agents.">
        <textarea data-field="summary" rows={2} maxLength={200} value={value.summary ?? ""} placeholder="e.g. A new or changed DNS record in the company's zones, within one working day"
          onChange={(e) => onChange({ summary: e.target.value.replace(/\s*\n\s*/g, " ") || undefined })} />
        {/* a suggestion, never something to fix: a service can be saved without it */}
        {!value.summary?.trim() && <p className="field-suggestion">Suggested: add a summary of {named}. Readers see it on its card and in the box of a pattern.</p>}
      </Field>
      <Field label="Performed by" hint="The team that does the work">
        <select data-field="team" value={value.team ?? ""} onChange={(e) => onChange({ team: e.target.value || undefined })}>
          <option value="">Choose the team…</option>
          {teams.map((g) => (g.label
            ? <optgroup key={g.label} label={g.label}>{g.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
            : g.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)))}
          {value.team && !teams.some((g) => g.teams.some((t) => t.id === value.team)) && <option value={value.team}>{value.team} (not in the list)</option>}
        </select>
      </Field>
      <Field label="Request form" hint="The address of the form where people ask for it, starting with https://">
        {/* an address typed without its beginning gets https:// when the field is left, as in a group's details */}
        <input data-field="form" type="text" inputMode="url" spellCheck={false} value={value.form ?? ""} placeholder="https://…" onChange={(e) => onChange({ form: e.target.value.trim() || undefined })}
          onBlur={(e) => { const v = withScheme(e.target.value); if (v !== e.target.value) onChange({ form: v.trim() || undefined }); }} />
      </Field>
      <Field label="Words of the button" hint="If left empty, the button says “Request this service”.">
        <input data-field="formLabel" maxLength={60} value={value.formLabel ?? ""} placeholder="Request this service" onChange={(e) => onChange({ formLabel: e.target.value || undefined })} />
      </Field>
      <div className="field">
        <span className="field-label" id={`desc-${value.id}`}>Description{" "}<em aria-hidden="true">What people get, what to prepare, how long it takes. Pictures cannot be added.</em></span>
        <RichEditor value={value.description ?? ""} labelledBy={`desc-${value.id}`} max={RICH_MAX} disabled={blocked} onChange={(html) => onChange({ description: html || undefined })}
          unsaved="Save the lists first: your other changes are kept until then."
          failed={value.description?.trim()
            ? <div className="rich-as-stored"><p className="muted small">The description as it is stored. It cannot be changed until the editor is loaded; everything else can be changed and saved.</p><RichText html={value.description} /></div>
            : <p className="muted small">No description yet. It can be written once the editor is loaded; everything else can be changed and saved.</p>} />
        {/* offered, not filled in: the headings every sample service uses */}
        {!plainOfHtml(value.description).trim() && (
          <p className="field-suggestion">Suggested: describe {named}: what people get, what to prepare, how long it takes.{" "}
            <button type="button" className="btn small" {...whileViewing(blocked).props} onClick={() => { onChange({ description: USUAL_HEADINGS }); typeUnderFirstHeading(); }}>Start with the usual headings</button></p>
        )}
      </div>
    </>
  );
}
