import { useCallback, useEffect, useRef, useState } from "react";
import type { Assignment, AuditEntry, Catalog, Contacts, DocMeta, DocVersion, Feedback, FeedbackByTarget, Me, Membership, Process, Role, Skill, SkillDetail, SkillPreview, Standard, TargetKind } from "../types";
import type { Conflict } from "./draftState";
import type { GroupKind } from "./members";
import { completeCatalog } from "./catalog";
import { completePerms } from "./rights";
import { parseRequestsQuery, requestsQuery, type DocRequest, type NewRequest, type RequestState, type RequestsView } from "./requests";
import type { Period, Statistics } from "./statistics";
import type { AdminUser, KnownPerson, UserRole } from "./users";
import { portalName, type Look } from "./theme";
import { today } from "./dates";

export class ApiError extends Error {
  /** Set when a save was refused because somebody else saved (or deleted) first. */
  conflict?: Conflict;
  /** Extra guidance changed meanwhile by somebody else: the text it holds now. */
  theirs?: string;
  constructor(public status: number, message: string) { super(message); }
}

/** Sent to the window when the server no longer knows the session (it expired, or was ended elsewhere). */
export const SIGNED_OUT = "pm:signed-out";
/** Sent when the person signed in again on the same page ("I have signed in"): what failed meanwhile asks again. */
export const SIGNED_IN = "pm:signed-in";

/** One place for every call to the server: JSON in and out, the CSRF header, readable errors. */
async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  return (await request<T>(method, path, body)).data;
}

/** What to say when the portal could not be reached at all; for a change, that nothing was saved. */
export const unreachableMessage = (method: string) =>
  `Could not reach the portal.${method === "GET" ? "" : " Nothing was saved."} Check your connection and try again.`;

/** True when a part of the app itself could not be fetched (the portal was out of reach, or replaced by a newer version). */
export const isLoadFailure = (message: string) =>
  /Unable to preload CSS|Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i.test(message);

/**
 * Whom the page acts as: the address `/api/me` gave it (`loadMe`). Sent with every change, so
 * that a page left open while an admin started or stopped viewing the portal as somebody else
 * in another tab is refused (409) instead of acting as the other one.
 */
export const ACTING_AS_HEADER = "X-Acting-As";
let actingAs = "";
/** The headers of every change: JSON, the CSRF header and whom the page acts as. */
export const changeHeaders = (contentType = "application/json"): Record<string, string> => ({
  "Content-Type": contentType, "X-Requested-With": "process-manager", ...(actingAs ? { [ACTING_AS_HEADER]: encodeURIComponent(actingAs) } : {}),
});

async function request<T>(method: string, path: string, body?: unknown): Promise<{ data: T; headers: Headers }> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: method === "GET" ? undefined : changeHeaders(),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, unreachableMessage(method));
  }
  if (res.status === 204) return { data: undefined as T, headers: res.headers };
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // The session ended. The page stays as it is - somebody may be in the middle of an edit -
    // and the app asks to sign in again on top of it.
    if (res.status === 401 && path !== "/api/me") {
      window.dispatchEvent(new Event(SIGNED_OUT));
      throw new ApiError(401, "You are signed out. Sign in again, then repeat what you were doing.");
    }
    const err = new ApiError(res.status, data?.error ?? `The portal could not do that (answer ${res.status}). Try again in a moment.`);
    if (res.status === 409 && data?.conflict) err.conflict = data.conflict as Conflict;
    if (res.status === 409 && typeof data?.guidance?.extra === "string") err.theirs = data.guidance.extra;
    throw err;
  }
  return { data: data as T, headers: res.headers };
}

/** Who is signed in. `adopt`: the page now acts as them (false: only looking, as the check for a changed view does). */
export async function loadMe(adopt = true): Promise<Me> {
  const me = await call<Me>("GET", "/api/me");
  if (adopt) actingAs = me.authenticated ? me.user?.email ?? "" : "";
  return me.perms ? { ...me, perms: completePerms(me.perms) } : me;
}
export const devLogin = (email: string) => call<void>("POST", "/auth/dev/login", { email });
export const logout = () => call<void>("POST", "/auth/logout");
/** An admin starts (and stops) viewing the portal as somebody else; `/api/me` then answers as that person, with `viewedBy`. */
export const startViewAs = (email: string) => call<{ email: string; name: string; until: string }>("POST", "/api/admin/view-as", { email });
export const stopViewAs = () => call<void>("DELETE", "/api/admin/view-as");
/** Everybody the portal knows by address, for choosing whose view to see (admins only). */
export const loadPeople = async () => (await call<{ people?: KnownPerson[] }>("GET", "/api/admin/people")).people ?? [];

// Content: processes, standards and the lists live in the database. Every save is a new
// version; a save says which version it was made from (`base`) and is refused when somebody
// else saved in the meantime (ApiError.conflict).
export type MetaById = Record<string, DocMeta>;
// `draft`: the revision of the working draft of a never-published document that the save replaces
const saveQuery = (base: number, note = "", draft?: number) => `?base=${base}${note.trim() ? `&note=${encodeURIComponent(note.trim())}` : ""}${draft ? `&draft=${draft}` : ""}`;

/** An older server sends no `createdAt`: the date of the last save stands in for it. */
export function completeMeta(meta: Record<string, Partial<DocMeta>> | undefined): MetaById {
  const out: MetaById = {};
  for (const [id, m] of Object.entries(meta ?? {})) out[id] = { version: 0, updatedAt: "", updatedBy: "", ...m, createdAt: m.createdAt || m.updatedAt || "" };
  return out;
}

/**
 * What the app knows about a document after a save: the server answers with the new version;
 * when the first version was saved stays as it was, and a save that shows it to readers for the
 * first time (`status` other than "draft") is when it was first published.
 */
export function savedMeta(before: DocMeta | undefined, saved: Partial<DocMeta> & { version: number }, doc: { status?: string }): DocMeta {
  const createdAt = saved.createdAt || before?.createdAt || saved.updatedAt || "";
  const publishedAt = saved.publishedAt || before?.publishedAt || (doc.status !== "draft" ? saved.updatedAt || undefined : undefined);
  return { ...before, ...saved, createdAt, ...(publishedAt ? { publishedAt } : {}) } as DocMeta;
}

export async function loadProcesses(): Promise<{ docs: Process[]; meta: MetaById }> {
  const r = await call<{ processes: Process[]; meta?: MetaById }>("GET", "/api/processes");
  return { docs: r.processes, meta: completeMeta(r.meta) };
}
export const putProcess = (p: Process, base: number, note?: string) => call<DocMeta>("PUT", `/api/processes/${p.id}${saveQuery(base, note)}`, p);
export const removeProcess = (id: string, base: number) => call<void>("DELETE", `/api/processes/${id}?base=${base}`);
export async function loadStandards(): Promise<{ docs: Standard[]; meta: MetaById }> {
  const r = await call<{ standards: Standard[]; meta?: MetaById }>("GET", "/api/standards");
  return { docs: r.standards, meta: completeMeta(r.meta) };
}
export const putStandard = (s: Standard, base: number, note?: string) => call<DocMeta>("PUT", `/api/standards/${s.id}${saveQuery(base, note)}`, s);
export const removeStandard = (id: string, base: number) => call<void>("DELETE", `/api/standards/${id}?base=${base}`);
/**
 * Saves a never-published process or standard that has a working draft as the document itself,
 * in place of the working draft of revision `draft`: the draft is removed in the same step. Refused
 * (409, a draft conflict) when the draft is gone or has another revision.
 */
export const putDocReplacingDraft = <T extends Process | Standard>(kind: TargetKind, doc: T, base: number, note: string, draft: number) =>
  call<DocMeta>("PUT", `${docsPath(kind, doc.id)}${saveQuery(base, note, draft)}`, doc);

// The working draft: one shared draft beside a process or standard, seen only by its editors -
// the unpublished changes to a published one, or what cannot be saved as a never-published one
// yet (something still to fix). Readers, skills and search never see it. `revision` counts the
// saves of the draft; a save says which one it was made from.
/** `updatedByName`: the person's name when the server knew it; `updatedBy` is their email. */
export interface WorkingDraft<T> { doc: T; base: number; revision: number; updatedBy: string; updatedByName?: string; updatedAt: string }
/** The stored document as a save of its working draft found it: somebody may have retired, unpublished or saved it meanwhile. */
export interface DocHead { version: number; status: "draft" | "active" | "deprecated"; updatedAt: string; updatedBy: string; updatedByName?: string }
export interface DraftSaved {
  revision: number; base: number; updatedBy: string; updatedByName?: string; updatedAt: string; document?: DocHead;
  /** The save made it the same as what readers see: there is no draft any more (revision 0, base the published version). */
  ended?: boolean;
}
const docsPath = (kind: TargetKind, id: string) => `/api/${kind === "process" ? "processes" : "standards"}/${encodeURIComponent(id)}`;
/** The working draft, or null when there is none. */
export async function loadWorkingDraft<T>(kind: TargetKind, id: string): Promise<WorkingDraft<T> | null> {
  // no draft: 204 without a body (an older server answered 404)
  try { return (await call<WorkingDraft<T> | undefined>("GET", `${docsPath(kind, id)}/draft`)) ?? null; } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}
/**
 * Saves the working draft on top of revision `rev` (0: creates it). `base`: the published version
 * the changes were made from - with rev 0 the draft is created on it (so that publishing meets
 * any version published since), with a revision it moves the draft onto that version. `known`: the
 * version of the document the screen knows - only used to say who deleted it, should it be gone.
 */
export const putWorkingDraft = <T>(kind: TargetKind, id: string, doc: T, rev: number, base?: number, known?: number) =>
  call<DraftSaved>("PUT", `${docsPath(kind, id)}/draft?rev=${rev}${base ? `&base=${base}` : ""}${known ? `&known=${known}` : ""}`, doc);
export const deleteWorkingDraft = (kind: TargetKind, id: string, rev: number) => call<void>("DELETE", `${docsPath(kind, id)}/draft?rev=${rev}`);
/** Publishes the working draft as the next version. `over`: publish it over a version somebody else published since. */
export const publishWorkingDraft = (kind: TargetKind, id: string, rev: number, note = "", over?: number) =>
  call<{ version: number }>("POST", `${docsPath(kind, id)}/publish?rev=${rev}${note.trim() ? `&note=${encodeURIComponent(note.trim())}` : ""}${over ? `&over=${over}` : ""}`);

/**
 * Records that a process or standard was reviewed and is still correct: today and the person's
 * name, as a version of its own. For the team that owns it and for whoever may edit it. `day` is
 * the person's own today (not the UTC day); the server takes it while it is today somewhere on
 * Earth, and its own (UTC) day otherwise (a computer whose clock is wrong).
 */
export const confirmReview = <T extends Process | Standard>(kind: TargetKind, id: string, base: number, day = today()) =>
  call<DocMeta & { document: T }>("POST", `/api/${kind === "process" ? "processes" : "standards"}/${id}/review?base=${base}&day=${day}`);

export async function loadCatalog(): Promise<{ catalog: Catalog; version: number }> {
  const { data: c, headers } = await request<Partial<Catalog>>("GET", "/api/catalog");
  return {
    catalog: completeCatalog(c),
    version: Number(headers.get("X-Document-Version") ?? 0) || 0,
  };
}
export const putCatalog = (c: Catalog, base: number, note?: string) => call<DocMeta>("PUT", `/api/catalog${saveQuery(base, note)}`, c);
/** How drafts use the entries of the lists, by "<list>/<id>" (for those who manage the lists): the working drafts the person may see in words, the other drafts counted. */
/** What drafts use of the lists: the working drafts the person may see, in words and (`open`) to open on the editing screen; the rest counted. */
export type DraftUses = Record<string, { by: string[]; hidden: number; open: { kind: TargetKind; id: string; title: string }[];
  /** Documents whose published version names the entry while their working draft (which the person may see) no longer does. */
  dropped?: { kind: TargetKind; id: string; title: string }[] }>;
export const loadDraftUses = async () => (await call<{ uses: DraftUses }>("GET", "/api/catalog/drafts")).uses;

export const loadHistory = async (kind: TargetKind | "catalog", id: string) => (await call<{ versions: DocVersion[] }>("GET", `/api/history/${kind}/${id}`)).versions;
export const loadVersion = <T>(kind: TargetKind | "catalog", id: string, version: number) => call<T>("GET", `/api/history/${kind}/${id}/${version}`);

export async function loadFeedback(): Promise<FeedbackByTarget> {
  const f = await call<Partial<FeedbackByTarget>>("GET", "/api/feedback");
  return { process: f.process ?? {}, standard: f.standard ?? {} };
}
export const createFeedback = (f: { targetKind: TargetKind; targetId: string; itemId?: string; kind: string; text: string }) => call<Feedback>("POST", "/api/feedback", f);
export const setAlsoHit = (id: string, on: boolean) => call<Feedback>(on ? "POST" : "DELETE", `/api/feedback/${id}/also-hit`);
export const setResolved = (id: string, resolved: boolean) => call<Feedback>("PATCH", `/api/feedback/${id}`, { resolved });
export const deleteFeedback = (id: string) => call<void>("DELETE", `/api/feedback/${id}`);

// views, bookmarks and upvotes: counted on the server; who viewed what is never shown
export interface EngagementCounts { views: number; people: number; downloads: number; upvotes: number; handled: number }
export interface EngagementData {
  counts: Record<TargetKind, Record<string, Partial<EngagementCounts>>>;
  mine: { bookmarks: { kind: TargetKind; id: string; at: string }[]; upvotes: { kind: TargetKind; id: string }[] };
}
export async function loadEngagement(): Promise<EngagementData> {
  const r = await call<Partial<EngagementData> | null>("GET", "/api/engagement");
  return {
    counts: { process: r?.counts?.process ?? {}, standard: r?.counts?.standard ?? {} },
    mine: { bookmarks: r?.mine?.bookmarks ?? [], upvotes: r?.mine?.upvotes ?? [] },
  };
}
/** Records a view; the answer is the document's numbers after it (an older server answers with nothing). */
export const recordViewOn = (kind: TargetKind, id: string) => call<{ views?: number; people?: number } | undefined>("POST", `/api/views/${kind}/${encodeURIComponent(id)}`);
export const setBookmark = (kind: TargetKind, id: string, on: boolean) => call<void>(on ? "PUT" : "DELETE", `/api/bookmarks/${kind}/${encodeURIComponent(id)}`);
export const setUpvote = (kind: TargetKind, id: string, on: boolean) => call<{ upvotes: number }>(on ? "PUT" : "DELETE", `/api/upvotes/${kind}/${encodeURIComponent(id)}`);

// skills and review agents generated from processes and standards
export const loadSkills = async () => (await call<{ skills: Skill[] }>("GET", "/api/skills")).skills;
export const loadSkill = (id: string) => call<SkillDetail>("GET", `/api/skills/${id}`);
export const loadSkillVersion = async (id: string, version: number) => (await call<{ content: string }>("GET", `/api/skills/${id}/versions/${version}`)).content;
/**
 * Saves a skill's extra guidance from `from`, the text the person opened: a save from an outdated
 * one is refused (409, `ApiError.theirs` the text it holds now). Without `from`: whatever it holds.
 */
export const putSkillExtra = (id: string, extra: string, from?: string) => call<SkillDetail>("PUT", `/api/skills/${id}/extra`, from === undefined ? { extra } : { extra, from });
/** What a pattern or standard as edited would generate (the skill workbench): stores, counts and logs nothing. */
export const previewSkill = (kind: TargetKind, id: string, doc: unknown) =>
  call<SkillPreview>("POST", `/api/${kind === "process" ? "processes" : "standards"}/${encodeURIComponent(id)}/skill-preview`, doc);

/** Who belongs to which team, platform and practice. Everyone who is signed in may read it. */
export const loadMembers = async () => (await call<{ members?: Membership[] }>("GET", "/api/members")).members ?? [];

// a team, platform or practice changed from its own page
const groupPath = (kind: GroupKind, id: string) => `/api/groups/${kind === "team" ? "teams" : kind === "platform" ? "platforms" : "practices"}/${encodeURIComponent(id)}`;
/** What `PUT …/details` takes: a field left out is not changed, "" removes it. */
export interface GroupDetails { description?: string; contact?: string; contacts?: Contacts | null }
/** Changes the description and the contact details of one group; the answer is the lists as stored. */
export const putGroupDetails = (kind: GroupKind, id: string, d: GroupDetails) =>
  call<{ catalog: Catalog; version: number }>("PUT", `${groupPath(kind, id)}/details`, d);
/** The people of a platform or practice after adding or removing a member; `note` says when nothing changed. */
export interface GroupPeople { members?: Membership[]; note?: string }
export const addGroupMember = (kind: "platform" | "practice", id: string, email: string) =>
  call<GroupPeople>("POST", `${groupPath(kind, id)}/members`, { email });
export const removeGroupMember = (kind: "platform" | "practice", id: string, email: string) =>
  call<GroupPeople>("DELETE", `${groupPath(kind, id)}/members?email=${encodeURIComponent(email)}`);

// admin panel
export interface Access { assignments: Assignment[]; bootstrapAdmins: string[]; roles: Role[] }
export const loadAccess = () => call<Access>("GET", "/api/admin/access");
export const grantAccess = (a: { email: string; role: Role; scope: string }) => call<Access>("POST", "/api/admin/access", a);
export const revokeAccess = (a: { email: string; role: Role; scope: string }) => call<Access>("DELETE", "/api/admin/access", a);
// People and all their roles at once (Admin > Access).
export const loadUsers = async () => (await call<{ users?: AdminUser[] }>("GET", "/api/admin/users")).users ?? [];
export const saveUserRoles = (email: string, roles: UserRole[]) => call<AdminUser>("PUT", `/api/admin/users/${encodeURIComponent(email)}`, { roles });
export const deleteUser = (email: string) => call<void>("DELETE", `/api/admin/users/${encodeURIComponent(email)}`);
/** A page of the activity log, newest first. `before` is the id of the last entry already shown. */
export const loadAudit = (limit = 100, before = 0) => call<{ entries: AuditEntry[]; more: boolean }>("GET", `/api/admin/audit?limit=${limit}${before ? `&before=${before}` : ""}`);
/** `source`: whether this installation can show its own source files (Admin › Code map); it runs beside its source code (`PM_SOURCE_DIR`). */
export interface SystemInfo { provider: string; baseUrl: string; notify: string; processes: number; standards: number; skills: number; assignments: number; openFeedback: number; source?: boolean }
export const loadSystem = () => call<SystemInfo>("GET", "/api/admin/system");
/** One source file of the portal, for Admin › Code map; admins only, and only where the portal runs beside its source (else 404). */
export interface SourceFile { path: string; text: string; bytes: number }
export const loadSource = (path: string) => call<SourceFile>("GET", `/api/admin/source?path=${encodeURIComponent(path)}`);

// The look of the portal (Admin › Theming). Everyone reads it through lib/theme.ts; admins read who
// changed it last and save it on top of the revision their changes were made from.
export interface SavedLook { look: Look; revision: number; updatedAt?: string; updatedBy?: string; updatedByName?: string }
export const loadAdminLook = () => call<SavedLook>("GET", "/api/admin/theme");
export const saveLook = (look: Look, rev: number) => call<SavedLook>("PUT", `/api/admin/theme?rev=${rev}`, look);

// requests for a process or standard that does not exist yet
export const loadRequests = async () => (await call<{ requests?: DocRequest[] }>("GET", "/api/requests")).requests ?? [];
export const createRequest = (r: NewRequest) => call<DocRequest>("POST", "/api/requests", r);
/** Votes for a request (or takes the vote back); the new number of votes. */
export const voteRequest = async (id: number, on: boolean) => (await call<{ votes: number }>(on ? "PUT" : "DELETE", `/api/requests/${id}/vote`)).votes;
export const setRequestState = (id: number, s: { state: RequestState; note?: string; linkedId?: string }) => call<DocRequest>("PUT", `/api/requests/${id}/state`, s);
export const withdrawRequest = (id: number) => call<void>("DELETE", `/api/requests/${id}`);
/** One place inside a document that search by meaning found, best first. */
export interface MeaningHit { part: string; item: string; label: string; snippet: string; score: number }
/** One document search by meaning found, with up to three places inside it. */
export interface MeaningResult { kind: TargetKind; id: string; score: number; hits: MeaningHit[] }
/**
 * Search by meaning on the server: published processes and standards, best first, and whether
 * more matched than were sent (`truncated`). Refused with 404 when it is switched off, 429 when
 * one person searches very often, 502 when the service that compares the texts cannot be
 * reached, 503 while it is not ready yet. A server that takes at most 100 is asked again for 100.
 */
export async function searchByMeaning(q: string, limit = 500): Promise<{ results: MeaningResult[]; truncated: boolean }> {
  const ask = (n: number) => call<{ results?: MeaningResult[]; truncated?: boolean } | null>("GET", `/api/search?q=${encodeURIComponent(q)}&limit=${n}`);
  let r: { results?: MeaningResult[]; truncated?: boolean } | null;
  try { r = await ask(limit); } catch (e) {
    if (!(e instanceof ApiError && e.status === 400 && limit > 100)) throw e;
    r = await ask(100);
  }
  return { results: Array.isArray(r?.results) ? r!.results : [], truncated: r?.truncated === true };
}

/** Use of processes and standards over a period, for admins. */
export const loadStatistics = (period: Period) => call<Statistics>("GET", `/api/admin/statistics?period=${period}`);

/** Personal "done" ticks, kept in the browser only - they are not part of the process definition. */
export function useProgress(processId: string) {
  const key = `pm:progress:${processId}`;
  const read = () => {
    try { return new Set<string>(JSON.parse(localStorage.getItem(key) ?? "[]")); } catch { return new Set<string>(); }
  };
  const [done, setDone] = useState<Set<string>>(read);
  useEffect(() => setDone(read()), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const persist = (s: Set<string>) => { try { localStorage.setItem(key, JSON.stringify([...s])); } catch { /* private mode */ } };
  const toggle = useCallback((id: string) => setDone((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    persist(next);
    return next;
  }), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const reset = useCallback(() => { const e = new Set<string>(); persist(e); setDone(e); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { done, toggle, reset };
}

/** "json": an older address of the text of a document; it now opens the editing screen. */
export type Tab = "flow" | "list" | "feedback" | "skills" | "json";
export type StandardTab = "doc" | "feedback" | "skills" | "json";
export type AdminSection = "access" | "lists" | "skills" | "health" | "activity" | "statistics" | "theming" | "system" | "code";
/**
 * Where Admin › Code map is: `category` is the category open (`#/admin/code/tables`), `file` a
 * file of it (`#/admin/code/tables/file/server/internal/db/db.go`), `q` the search of the
 * overview (`#/admin/code?q=vector`), `at` the place on a category's or a file's page it opens at
 * (`#/admin/code/tables?at=table-documents`, `…/file/…/store.go?at=req-2`; see `anchorOf` in
 * `src/lib/codemap.ts`). An unknown category or file is kept: the page says it is not there.
 */
export interface CodeView { category?: string; file?: string; q?: string; at?: string }
/** What the list of services shows: the words searched for, the team chosen and the page (`#/services?q=dns&team=dns-team&page=2`). */
export interface ServicesView { q?: string; team?: string; at?: number; /** the page size, when it is not the built-in one */ size?: number }
/** Which file of a document's Skills tab is shown, and which version (left out: the skill, the latest). */
export interface SkillView { file?: "review"; version?: number }
/** Admin › Skills: the search and the kind chosen, as the lists keep theirs. */
export interface SkillsView { q?: string; skillKind?: "skill" | "review-agent"; /** last change first; left out: by name */ skillSort?: "updated" }
/** `item` is the step or the requirement that is open, so that a link can point at one. */
export type Route =
  | { page: "home" } | ({ page: "search" } & SearchState)
  | ({ page: "library" } & ListState) | ({ page: "standards" } & ListState) | ({ page: "catalog" } & CatalogView) | { page: "guide" } | { page: "mine" }
  | ({ page: "requests" } & RequestsView)
  | ({ page: "admin"; section: AdminSection } & CodeView & CatalogView & Pick<SkillsView, "skillKind" | "skillSort">)
  | ({ page: "process"; id: string; tab: Tab; item?: string } & SkillView)
  | ({ page: "standard"; id: string; tab: StandardTab; item?: string } & SkillView)
  /** The editing screen; `item` is the step or requirement that is selected. */
  | { page: "edit-process"; id: string; item?: string }
  | { page: "edit-standard"; id: string; item?: string }
  /** The page of a team, a platform or a practice. */
  | { page: "group"; kind: GroupKind; id: string }
  /** The page of a tribe (a group of teams) or a domain (a group of tribes). */
  | { page: "pillar" | "tribe" | "domain"; id: string }
  /** The page of one architecture (the lists' key `patterns`). */
  | { page: "architecture"; id: string }
  /** The list of services, and the page of one. */
  | ({ page: "services" } & ServicesView)
  | { page: "service"; id: string }
  /** An address the app cannot read at all: a page that says so (never Home under a wrong address). */
  | { page: "nowhere"; hash: string };

/** The lists, as the address names them. */
export const CATALOG_LISTS = ["teams", "pillars", "tribes", "domains", "practices", "platforms", "categories", "tools", "patterns", "tiers", "paths", "environments", "languages", "services"] as const;
export type CatalogList = (typeof CATALOG_LISTS)[number];
/** Which list of Teams or Tools is open and which entry is chosen: `#/teams/platforms/google-cloud`. */
export interface CatalogView { place?: ListPlace; list?: CatalogList; id?: string; /** the search of a reader's Teams or Tools */ q?: string }
/**
 * The lists are three places, in the top bar and in Admin: Teams (who: the teams and their groups,
 * practices, platforms), Tools (what things are built with and where rules apply) and Services
 * (what teams do for others on request: one list, with a place and a page of its own for readers,
 * `#/services`, `#/service/:id`). Each list is in one of them; each place opens on its first list.
 */
export type ListPlace = "teams" | "tools" | "services";
export const PLACE_LISTS: Record<ListPlace, readonly CatalogList[]> = {
  teams: ["teams", "pillars", "tribes", "domains", "practices", "platforms"],
  tools: ["tools", "categories", "patterns", "tiers", "paths", "environments", "languages"],
  services: ["services"],
};
/** The place a list is in. */
export const placeOfList = (list: CatalogList): ListPlace => (list === "services" ? "services" : PLACE_LISTS.tools.includes(list) ? "tools" : "teams");
/** What each place of the lists is called, in the top bar and in Admin's side menu. */
export const PLACE_WORD: Record<ListPlace, string> = { teams: "Teams", tools: "Tools", services: "Services" };
/** The place a view of the lists is in: its list's, else the one it names, else Teams. */
export const placeOfView = (v: CatalogView): ListPlace => (v.list ? placeOfList(v.list) : v.place ?? "teams");
/** `#/teams`, `#/tools/paths`, `#/teams/teams/dns-team`: the place, then the list unless it is the place's first and no entry is named. */
function listsPath(base: string, v: CatalogView): string {
  const place = placeOfView(v);
  // the services are one list: Admin's address names the entry right after the place
  // (`#/admin/services/dns-record-change`); readers have the place and a page of their own
  if (place === "services") return base === "#/" ? (v.id ? `#/service/${v.id}` : "#/services") : `${base}services${v.id ? `/${v.id}` : ""}`;
  const list = v.list && (v.id || v.list !== PLACE_LISTS[place][0]) ? `/${LIST_TO_ADDRESS[v.list] ?? v.list}${v.id ? `/${v.id}` : ""}` : "";
  return `${base}${place}${list}`;
}
/**
 * The reader's page of an entry of the lists: a service, an architecture, a team, a platform, a
 * practice, a pillar, a tribe and a domain have a page of their own; any other entry is shown in
 * its place (Teams or Tools). For a reader sent a link to the entry in Admin.
 */
export function readerPageOf(list: CatalogList, id: string): Route {
  if (list === "services") return { page: "service", id };
  if (list === "patterns") return { page: "architecture", id };
  if (list === "teams" || list === "platforms" || list === "practices") return { page: "group", kind: list === "teams" ? "team" : list === "platforms" ? "platform" : "practice", id };
  if (list === "pillars" || list === "tribes" || list === "domains") return { page: list === "pillars" ? "pillar" : list === "tribes" ? "tribe" : "domain", id };
  return { page: "catalog", place: placeOfList(list), list, id };
}
/** A reader's address of the lists: the services have a place and a page of their own. */
function readerLists(v: CatalogView): Route {
  if (v.place !== "services") return { page: "catalog", ...v };
  return v.id ? { page: "service", id: v.id } : { page: "services" };
}
/** The search and the team chosen on the list of services, from its address. */
function parseServicesQuery(query: string): ServicesView {
  const v: ServicesView = {};
  for (const part of query.split("&")) {
    if (part.startsWith("q=")) { const q = decode(part.slice(2)); if (q.trim()) v.q = q; }
    if (part.startsWith("team=")) { const t = decodePart(part.slice(5)).trim(); if (/^[a-z0-9-]+$/.test(t)) v.team = t; }
    if (part.startsWith("page=")) { const n = Number(part.slice(5)); if (Number.isInteger(n) && n > 1) v.at = n; }
    if (part.startsWith("size=")) { const n = Number(part.slice(5)); if (SEARCH_SIZES.includes(n)) v.size = n; }
  }
  return v;
}
/** A place of the lists read from an address: `teams` or `tools`, then a list and an entry; anything not known is left out. */
function parseLists(place: ListPlace | undefined, list: string | undefined, id: string | undefined): CatalogView {
  const known = listOfAddress(list);
  if (!known) return place ? { place } : {};
  return { place: placeOfList(known), list: known, ...(id ? { id } : {}) };
}

/**
 * What the results page shows: the words searched for and the filters. Several values of one
 * filter mean "any of these"; different filters all apply. Empty ones are left out.
 */
export interface SearchState {
  q?: string;
  type?: TargetKind[];
  rigour?: import("../types").Rigour[];
  category?: string[];
  practice?: string[];
  platform?: string[];
  /** The team that maintains it. */
  owner?: string[];
  /** The paths it is for (greenfield, paved path…); "-" for what names none. */
  path?: string[];
  /** The architecture patterns it is tagged with (a tag: what is not tagged has no value). */
  pattern?: string[];
  /** The page of the results shown, from 1 (1 is left out of the address). */
  pageNo?: number;
  /** How many results a page shows: 12, 24 or 48; left out, the person's own choice. */
  size?: number;
  /** Search by meaning, or both ways; left out, by words. */
  mode?: "meaning" | "both";
  /** The order: newest first (date added), recently updated first; left out, the best match (or by name). */
  sort?: "newest" | "updated";
}
/** What the list of processes or of standards carries in its address: the search, the filters, the page, the order. */
export type ListState = Omit<SearchState, "type" | "mode">;
/** Only what a list keeps of a search address. */
const listOf = (r: SearchState): ListState => { const { type: _t, mode: _m, ...rest } = r; void _t; void _m; return rest; };
const SEARCH_LISTS = ["type", "rigour", "category", "practice", "platform", "owner", "path", "pattern"] as const;
/**
 * The address has words of its own where the data keeps older ones: the kind "process" is a
 * pattern in the address (`type=pattern`), the tag the data calls "patterns" is an architecture
 * (`architecture=api-first`, `#/tools/architectures/…`). Both directions are mapped here and only
 * here; the older words (`type=process`, `pattern=…`, `#/processes`, `#/tools/patterns`) are still
 * read, and `correctedAddress` replaces them.
 */
const ADDRESS_KEY: Partial<Record<(typeof SEARCH_LISTS)[number], string>> = { pattern: "architecture" };
/** A key of the address to the filter it means: the new word, or the older one. */
const KEY_OF_ADDRESS: Record<string, (typeof SEARCH_LISTS)[number]> = {
  ...Object.fromEntries(SEARCH_LISTS.map((k) => [ADDRESS_KEY[k] ?? k, k])), pattern: "pattern" /* older: the tag */,
};
/** A kind in the address and in the data. */
const KIND_TO_ADDRESS: Record<string, string> = { process: "pattern", standard: "standard" };
const KIND_OF_ADDRESS: Record<string, string> = { pattern: "process", process: "process" /* older */, standard: "standard" };
/** A list in the address and in the data: the tag's list is "architectures" in the address. */
const LIST_TO_ADDRESS: Partial<Record<string, string>> = { patterns: "architectures" };
const LIST_OF_ADDRESS: Record<string, string> = { architectures: "patterns" };
/** The list of the data an address's word names (`architectures`, or the older `patterns`); undefined for a word that names none. */
export const listOfAddress = (word: string | undefined): CatalogList | undefined => {
  const list = word ? LIST_OF_ADDRESS[word] ?? word : undefined;
  return list && (CATALOG_LISTS as readonly string[]).includes(list) ? (list as CatalogList) : undefined;
};
const SEARCH_SIZES = [12, 24, 48];
const SEARCH_ALLOWED: Partial<Record<(typeof SEARCH_LISTS)[number], string[]>> = { type: ["process", "standard"], rigour: ["mandatory", "recommended", "optional"] };
/**
 * A value from the address in plain text. A broken escape (a typed "100%") is kept as it was
 * typed instead of losing the whole value; the escapes around it are still read.
 */
export function decode(s: string): string {
  const text = s.replace(/\+/g, " ");
  try { return decodeURIComponent(text); } catch {
    return text.replace(/(%[0-9A-Fa-f]{2})+/g, (run) => { try { return decodeURIComponent(run); } catch { return run; } });
  }
}
/** `#/search?q=…&platform=azure,github`: unknown or empty parts are ignored. */
function parseSearch(query: string): Route {
  const r: { page: "search" } & SearchState = { page: "search" };
  for (const part of query.split("&")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq), raw = part.slice(eq + 1);
    if (key === "q") { const q = decode(raw); if (q.trim()) r.q = q; continue; }
    if (key === "page") { if (/^[1-9]\d{0,5}$/.test(raw)) r.pageNo = Number(raw); continue; }
    if (key === "size") { if (SEARCH_SIZES.includes(Number(raw)) && /^\d+$/.test(raw)) r.size = Number(raw); continue; }
    if (key === "mode") { if (raw === "meaning" || raw === "both") r.mode = raw; continue; }
    if (key === "sort") { if (raw === "newest" || raw === "updated") r.sort = raw; continue; }
    const k = KEY_OF_ADDRESS[key];
    if (!k) continue;
    const read = raw.split(",").map((v) => decode(v).trim()).map((v) => (k === "type" ? KIND_OF_ADDRESS[v] ?? "" : v));
    // the new and the older key of one filter (`architecture=` beside `pattern=`) add up
    const values = [...new Set([...((r[k] as string[] | undefined) ?? []), ...read.filter((v) => v && (!SEARCH_ALLOWED[k] || SEARCH_ALLOWED[k]!.includes(v)))])];
    if (values.length) r[k] = values as never; // checked against the allowed values above
  }
  return r;
}
function searchHref(r: SearchState, path = "#/search"): string {
  const parts: string[] = [];
  if (r.q?.trim()) parts.push(`q=${encodeURIComponent(r.q)}`);
  for (const k of SEARCH_LISTS) {
    if (r[k]?.length) parts.push(`${ADDRESS_KEY[k] ?? k}=${(r[k] as string[]).map((v) => (k === "type" ? KIND_TO_ADDRESS[v] ?? v : v)).map(encodeURIComponent).join(",")}`);
  }
  if (r.pageNo && Number.isInteger(r.pageNo) && r.pageNo > 1) parts.push(`page=${r.pageNo}`);
  if (r.size && SEARCH_SIZES.includes(r.size)) parts.push(`size=${r.size}`);
  if (r.mode === "meaning" || r.mode === "both") parts.push(`mode=${r.mode}`);
  if (r.sort === "newest" || r.sort === "updated") parts.push(`sort=${r.sort}`);
  return `${path}${parts.length ? `?${parts.join("&")}` : ""}`;
}

/** A part of a path in the address, decoded; a broken escape is kept as it was written. */
const decodePart = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
function parseCode(category: string | undefined, file: string | undefined, query: string | undefined): CodeView {
  const v: CodeView = {};
  const c = category ? decodePart(category).trim() : "";
  if (c) {
    v.category = c;
    const f = (file ?? "").split("/").filter(Boolean).map(decodePart).join("/");
    if (f) v.file = f;
  }
  for (const part of (query ?? "").split("&")) {
    if (part.startsWith("q=") && !v.category) { const q = decode(part.slice(2)); if (q.trim()) v.q = q; }
    if (part.startsWith("at=") && v.category) { const at = decodePart(part.slice(3)).trim(); if (at) v.at = at; }
  }
  return v;
}
/** The address of a place in Admin › Code map: each part of a file's path is encoded on its own, the slashes stay. */
function codeHref(v: CodeView): string {
  if (!v.category) return `#/admin/code${v.q?.trim() ? `?q=${encodeURIComponent(v.q)}` : ""}`;
  const file = v.file ? `/file/${v.file.split("/").filter(Boolean).map(encodeURIComponent).join("/")}` : "";
  return `#/admin/code/${encodeURIComponent(v.category)}${file}${v.at?.trim() ? `?at=${encodeURIComponent(v.at.trim())}` : ""}`;
}

/** The word after a reader's page's id ("#/p/x/checklist" -> "checklist"). */
const readerTab = (h: string) => /^#\/[ps]\/[a-z0-9-]+\/([^/?#]+)/.exec(h)?.[1] ?? "";
/** Words people may type for a tab, read as the tab they mean (its name on the page); any other word opens the first tab. */
const TAB_WORD: Record<"process" | "standard", Record<string, string>> = {
  process: { map: "flow", checklist: "list" },
  standard: { requirements: "doc" },
};

/** The addresses that take a query (a search, filters, a page); on any other the query is nothing. */
const TAKES_QUERY = /^#\/(search|patterns|processes|standards|services|requests|teams|tools|catalog|admin\/skills|admin\/code)(\/|$)/;
/**
 * An address as the app reads it: ids and words without regard to capitals or percent-encoding
 * (a requirement's id is in capitals, everything else in small letters), a trailing slash is
 * nothing, and a query only where the address takes one. The code map's addresses name files and
 * are taken as written. `correctedAddress` puts the result in the browser's address in place.
 */
export function canonicalHash(h: string): string {
  if (!h.startsWith("#/")) return h;
  const q = h.indexOf("?");
  const path = q < 0 ? h : h.slice(0, q), query = q < 0 ? "" : h.slice(q + 1);
  if (/^#\/admin\/code(\/|$)/i.test(path)) return `#/admin/code${path.slice("#/admin/code".length)}${query ? `?${query}` : ""}`;
  const raw = path.slice(2).split("/").filter(Boolean).map(decodePart);
  const segs = raw.map((x) => x.toLowerCase());
  // a requirement of a standard (`#/s/x/doc/SEC-LOG-02`, `…/edit/SEC-LOG-02`): its id is in capitals
  if (segs[0] === "s" && segs.length >= 4 && segs[2] !== "skills") segs[3] = raw[3].toUpperCase();
  const right = `#/${segs.join("/")}`;
  return query && TAKES_QUERY.test(right) ? `${right}?${query}` : right;
}
const parse = (h: string = location.hash): Route => parseExact(canonicalHash(h));
/** The skill of a document's Skills tab in the address: `/skills`, `/skills/review`, `/skills/v2`, `/skills/review/v2`. */
const SKILLS_TAIL = /^(?:\/(skill|review))?(?:\/v([1-9]\d{0,5}))?\/?$/;
const parseExact = (h: string): Route => {
  const search = h.match(/^#\/search(?:\?(.*))?$/);
  if (search) return parseSearch(search[1] ?? "");
  // the list of patterns (`#/patterns`; the older `#/processes` is read the same and corrected)
  const list = h.match(/^#\/(patterns|processes|standards)(?:\?(.*))?$/);
  if (list) {
    const { page: _p, ...state } = parseSearch(list[2] ?? "") as { page: "search" } & SearchState;
    void _p;
    return { page: list[1] === "standards" ? "standards" : "library", ...listOf(state) };
  }
  if (h.startsWith("#/processes") || h.startsWith("#/patterns")) return { page: "library" };
  // Teams and Tools; the older one place "Teams & tools" (#/catalog…) leads to the same list and entry
  const place = h.match(/^#\/(teams|tools)(?:\/([a-z]+)(?:\/([a-z0-9-]+))?)?\/?(?:\?(.*))?$/);
  if (place) {
    const v = readerLists(parseLists(place[1] as ListPlace, place[2], place[3]));
    const q = /(?:^|&)q=([^&]*)/.exec(place[4] ?? "")?.[1];
    return v.page === "catalog" && q && decode(q).trim() ? { ...v, q: decode(q) } : v;
  }
  const cat = h.match(/^#\/catalog(?:\/([a-z]+)(?:\/([a-z0-9-]+))?)?\/?$/);
  if (cat) return readerLists(parseLists("teams", cat[1], cat[2]));
  // the plural with an entry (a likely slip) is that service's page; the address is corrected
  const servicePlural = h.match(/^#\/services\/([a-z0-9-]+)\/?$/);
  if (servicePlural) return { page: "service", id: servicePlural[1] };
  const services = h.match(/^#\/services(?:\?(.*))?$/);
  if (services) return { page: "services", ...parseServicesQuery(services[1] ?? "") };
  const service = h.match(/^#\/service\/([a-z0-9-]+)\/?$/);
  if (service) return { page: "service", id: service[1] };
  if (h.startsWith("#/catalog")) return { page: "catalog", place: "teams" };
  if (h.startsWith("#/guide")) return { page: "guide" };
  if (h.startsWith("#/mine")) return { page: "mine" };
  if (h.startsWith("#/standards")) return { page: "standards" };
  // an architecture's page; `#/architectures/<id>`, a likely slip, is read the same and corrected
  const architecture = h.match(/^#\/architectures?\/([a-z0-9-]+)\/?$/);
  if (architecture) return { page: "architecture", id: architecture[1] };
  const cluster = h.match(/^#\/(pillar|tribe|domain)\/([a-z0-9-]+)\/?$/);
  if (cluster) return { page: cluster[1] as "pillar" | "tribe" | "domain", id: cluster[2] };
  const group = h.match(/^#\/(team|platform|practice)\/([a-z0-9-]+)\/?$/);
  if (group) return { page: "group", kind: group[1] as GroupKind, id: group[2] };
  const requests = h.match(/^#\/requests(?:\?(.*))?$/);
  if (requests) return { page: "requests", ...parseRequestsQuery(requests[1] ?? "") };
  const code = h.match(/^#\/admin\/code(?:\/([^/?#]+)(?:\/file(?:\/([^?#]*))?)?)?\/?(?:\?(.*))?$/);
  if (code) return { page: "admin", section: "code", ...parseCode(code[1], code[2], code[3]) };
  // Admin's two entries of the lists, Teams and Tools, at a list and an entry ("Edit in Admin ›
  // Teams" on a pillar's page); the older #/admin/lists… opens the right one of the two
  // Admin › Services: one list, so the entry comes right after the place; `services/<id>` (the
  // way the other places write it) is read as the same and corrected
  const adminServices = h.match(/^#\/admin\/services(?:\/([a-z0-9-]+))?(?:\/([a-z0-9-]+))?\/?$/);
  if (adminServices) {
    // another list and its entry (`#/admin/services/teams/x`) is that list's entry, in its own place
    if (adminServices[2] && adminServices[1] !== "services" && listOfAddress(adminServices[1]))
      return { page: "admin", section: "lists", ...parseLists(undefined, adminServices[1], adminServices[2]) };
    const id = adminServices[2] ? (adminServices[1] === "services" ? adminServices[2] : undefined) : adminServices[1];
    // without an entry it names only the place: Admin goes back to the service last shown there
    return { page: "admin", section: "lists", place: "services", ...(id ? { list: "services", id } : {}) };
  }
  const adminLists = h.match(/^#\/admin\/(teams|tools|lists)(?:\/([a-z]+)(?:\/([a-z0-9-]+))?)?\/?$/);
  if (adminLists) return { page: "admin", section: "lists", ...parseLists(adminLists[1] === "tools" ? "tools" : "teams", adminLists[2], adminLists[3]) };
  // Admin › Skills names the skill shown, so that it can be linked and survives a reload
  const adminSkill = h.match(/^#\/admin\/skills(?:\/([a-z0-9-]+))?\/?(?:\?(.*))?$/);
  if (adminSkill) {
    const query = adminSkill[2] ?? "";
    const q = decode(/(?:^|&)q=([^&]*)/.exec(query)?.[1] ?? "");
    const k = /(?:^|&)kind=([^&]*)/.exec(query)?.[1];
    return { page: "admin", section: "skills", ...(adminSkill[1] ? { id: adminSkill[1] } : {}), ...(q.trim() ? { q } : {}),
      ...(k === "skill" || k === "review-agent" ? { skillKind: k } : {}), ...(/(?:^|&)sort=updated(?:&|$)/.test(query) ? { skillSort: "updated" as const } : {}) };
  }
  const admin = h.match(/^#\/admin(?:\/(access|lists|skills|health|activity|statistics|theming|system|code))?/);
  if (admin) return { page: "admin", section: (admin[1] as AdminSection) ?? "access" };
  const es = h.match(/^#\/s\/([a-z0-9-]+)\/(?:edit(?:\/([A-Z][A-Z0-9-]*))?|json)/);
  if (es) return { page: "edit-standard", id: es[1], ...(es[2] ? { item: es[2] } : {}) };
  const ep = h.match(/^#\/p\/([a-z0-9-]+)\/(?:edit(?:\/([a-z0-9-]+))?|json)/);
  if (ep) return { page: "edit-process", id: ep[1], ...(ep[2] ? { item: ep[2] } : {}) };
  // the Skills tab: which file and which version (`#/s/x/skills/review/v2`)
  const sk = h.match(/^#\/([ps])\/([a-z0-9-]+)\/skills(\/.*)?$/);
  if (sk) {
    const t = SKILLS_TAIL.exec(sk[3] ?? "");
    const view: SkillView = { ...(t?.[1] === "review" && sk[1] === "s" ? { file: "review" as const } : {}), ...(t?.[2] ? { version: Number(t[2]) } : {}) };
    return sk[1] === "s" ? { page: "standard", id: sk[2], tab: "skills", ...view } : { page: "process", id: sk[2], tab: "skills", ...view };
  }
  const s = h.match(/^#\/s\/([a-z0-9-]+)(?:\/(doc|feedback)(?:\/([A-Z][A-Z0-9-]*))?)?/);
  if (s) {
    // an older word for a tab keeps the requirement after it (`/requirements/SEC-LOG-02` is `/doc/SEC-LOG-02`)
    const tab = (s[2] as StandardTab) ?? (TAB_WORD.standard[readerTab(h)] as StandardTab | undefined) ?? "doc";
    const item = s[3] ?? (!s[2] && TAB_WORD.standard[readerTab(h)] ? /^#\/s\/[a-z0-9-]+\/[^/?#]+\/([A-Z][A-Z0-9-]*)/.exec(h)?.[1] : undefined);
    return { page: "standard", id: s[1], tab, ...(item ? { item } : {}) };
  }
  const m = h.match(/^#\/p\/([a-z0-9-]+)(?:\/(flow|list|feedback)(?:\/([a-z0-9-]+))?)?/);
  if (m) {
    const tab = (m[2] as Tab) ?? (TAB_WORD.process[readerTab(h)] as Tab | undefined) ?? "flow";
    const item = m[3] ?? (!m[2] && TAB_WORD.process[readerTab(h)] ? /^#\/p\/[a-z0-9-]+\/[^/?#]+\/([a-z0-9-]+)/.exec(h)?.[1] : undefined);
    return { page: "process", id: m[1], tab, ...(item ? { item } : {}) };
  }
  // Home, or an address the app cannot read: a page that says so, the address left as it is
  return h === "" || h === "#" || h === "#/" || !h.startsWith("#/") ? { page: "home" } : { page: "nowhere", hash: h };
};
/** The route an address stands for; exported for tests. */
export const parseRoute = (hash: string): Route => parse(hash);

// ---------- unsaved work
// A page that has unsaved edits says so here. Leaving it then asks first: moving on inside the
// app (a link, Back, signing out) and closing or reloading the tab.

const unsaved = new Map<string, string>(); // what is being edited -> what to call it
/**
 * The places a route keeps open: leaving all places where something is edited is what loses
 * the edits. A process or standard is edited only on its editing screen (with its JSON); the
 * reader's page edits nothing.
 */
const placesOf = (r: Route): string[] => {
  if (r.page === "edit-process" || r.page === "edit-standard") {
    const doc = `${r.page === "edit-process" ? "process" : "standard"}/${r.id}`;
    return [doc, `${doc}#json`];
  }
  if (r.page === "admin" && r.section === "theming") return ["theme"];
  return r.page === "admin" && r.section === "lists" ? ["catalog"] : [];
};

const beforeUnload = (e: BeforeUnloadEvent) => { if (unsaved.size) e.preventDefault(); };
let listening = false;

/** Marks something as having unsaved edits until the returned function is called. */
export function guardLeaving(key: string, what: string): () => void {
  unsaved.set(key, what);
  if (!listening && typeof window !== "undefined") { window.addEventListener("beforeunload", beforeUnload); listening = true; }
  return () => { if (unsaved.get(key) === what) unsaved.delete(key); };
}
/** Forgets the unsaved edits of something that is gone, e.g. after it was deleted. */
export function forgetUnsaved(key: string) {
  for (const k of [...unsaved.keys()]) if (k === key || k.startsWith(`${key}#`)) unsaved.delete(k);
}
/** Whether this thing has unsaved edits. */
export const hasUnsaved = (key: string) => unsaved.has(key);
/** What would be lost by going to `to` (or by leaving the app when `to` is missing), if anything. */
export function unsavedWork(to?: Route): string | null {
  const staying = to ? placesOf(to) : [];
  for (const [key, what] of unsaved) if (!staying.includes(key)) return what;
  return null;
}

// Where the edits can be saved from the question itself: the editing screen offers its own
// "Save draft" (never a second way to save). Resolves to true once saved.
type Saver = () => Promise<boolean>;
const savers = new Map<string, Saver>();
/** Offers `save` for the unsaved edits under `key` while the returned function is not called. */
export function offerSaving(key: string, save: Saver): () => void {
  savers.set(key, save);
  return () => { if (savers.get(key) === save) savers.delete(key); };
}
/**
 * How the edits lost by going to `to` (or by leaving the app) can be saved first: only when
 * everything that would be lost can be (text with problems in the JSON cannot); null otherwise.
 */
export function unsavedSaver(to?: Route): Saver | null {
  const staying = to ? placesOf(to) : [];
  const lost = [...unsaved.keys()].filter((k) => !staying.includes(k));
  if (!lost.length || !lost.every((k) => savers.has(k))) return null;
  const all = lost.map((k) => savers.get(k)!);
  return async () => { for (const save of all) if (!(await save())) return false; return true; };
}

/** Asked before a move that would lose unsaved edits; `save` when they can be saved first. True: go. */
export type LeaveQuestion = (what: string, save?: Saver | null) => Promise<boolean>;
// Set by the app (useRoute).
let confirmLeave: LeaveQuestion | undefined;
// An address the person agreed to move to although edits are lost.
let agreed: string | null = null;

/** Goes to `hash`, after asking when unsaved edits would be lost. */
async function moveTo(hash: string, replace = false) {
  const lost = unsavedWork(parse(hash));
  if (lost && confirmLeave && !(await confirmLeave(lost, unsavedSaver(parse(hash))))) return;
  if (lost) agreed = hash;
  if (!replace) { location.hash = hash; return; }
  // the same place in the browser's history, under another address
  history.replaceState(history.state, "", hash);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

type Mark = { pm?: number } | null;

/**
 * The addresses of this tab's history as the app has seen them, by the running number of each entry
 * (`pm`), and the number of the entry shown: where the person came from, for a way back that goes
 * back in the history instead of adding an entry ("Back to reading"). Only what was seen since the
 * app was loaded; before that nothing is known, and the caller replaces instead.
 */
const trail = new Map<number, string>();
let trailAt = 0;
/**
 * How many entries back the history leaves what `over` says is still the same thing (the editing
 * screen of one document, its steps chosen) and the address found there; `steps` 0 when not known.
 */
/** The address of the entry before the one shown (also while the app has not yet caught up with a move); undefined when not known. */
export function previousAddress(): string | undefined {
  return trail.get(trailAt) === location.hash ? trail.get(trailAt - 1) : trail.get(trailAt);
}
export function backOver(over: (hash: string) => boolean): { steps: number; to?: string } {
  let i = trailAt;
  while (trail.has(i) && over(trail.get(i)!)) i--;
  return trail.has(i) && i < trailAt ? { steps: trailAt - i, to: trail.get(i) } : { steps: 0 };
}

/**
 * The current route. `ask` is asked before a move that would lose unsaved edits. Links and
 * buttons of the app are stopped before anything happens. The Back and Forward buttons and a
 * typed address have already moved when the app hears of them: the browser is then sent back
 * to where it was while asking, and on "leave" the same move is made again - so the history
 * stays as it was either way.
 */
export function useRoute(ask?: LeaveQuestion): Route {
  const [route, setRoute] = useState<Route>(() => parse());
  confirmLeave = ask;
  useEffect(() => {
    // every entry of the history gets a running number, so that a move can be told from its opposite
    let position = (history.state as Mark)?.pm ?? 0;
    if ((history.state as Mark)?.pm === undefined) history.replaceState({ pm: position }, "");
    trail.set(position, location.hash); trailAt = position;
    let undoing = 0; // moves of our own that put the browser back: not news
    // where the browser itself says we are in its history, where it can tell (most browsers do)
    const at = (): number | undefined => (window as { navigation?: { currentEntry?: { index: number } } }).navigation?.currentEntry?.index;
    let index = at();
    let shown = location.hash; // the address of what is on screen
    const on = async () => {
      if (undoing > 0) { undoing--; return; }
      const target = location.hash;
      const mark = (history.state as Mark)?.pm;
      const fresh = mark === undefined; // an entry the browser just added (a typed address, a link)
      const lost = target === agreed ? null : unsavedWork(parse(target));
      agreed = null;
      if (!lost || !confirmLeave) {
        if (fresh) { position += 1; history.replaceState({ pm: position }, ""); } else position = mark;
        // a new entry ends what was ahead of it; every entry keeps the address it shows now
        if (fresh) for (const k of [...trail.keys()]) if (k > position) trail.delete(k);
        trail.set(position, target); trailAt = position;
        index = at();
        shown = target;
        setRoute(parse(target));
        return;
      }
      // The move that undoes what the browser just did: from its own count where it has one,
      // else from our numbers. An entry without a number may be a new one or one from before
      // the app was loaded; without the browser's count there is no telling which, and then
      // the address is put back in place instead of guessing a direction.
      const now = at();
      const back = now !== undefined && index !== undefined ? index - now : fresh ? 0 : position - mark;
      if (back === 0) {
        history.replaceState(history.state, "", shown || "#/");
        if (await confirmLeave(lost, unsavedSaver(parse(target)))) { agreed = target; location.hash = target; }
        return;
      }
      undoing++;
      history.go(back);
      if (await confirmLeave(lost, unsavedSaver(parse(target)))) {
        agreed = target;
        history.go(-back);
      }
    };
    // a link inside the app: ask before following it, so that "Stay" leaves no trace
    const click = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href^='#/']") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || !unsavedWork(parse(a.hash))) return;
      e.preventDefault();
      void moveTo(a.hash);
    };
    window.addEventListener("hashchange", on);
    document.addEventListener("click", click, true);
    return () => { window.removeEventListener("hashchange", on); document.removeEventListener("click", click, true); };
  }, []);
  return route;
}

/** `/review/v2` after `skills`: the review agent, an older version; nothing for the skill, the latest. */
const skillTail = (v: SkillView) => `${v.file === "review" ? "/review" : ""}${v.version ? `/v${v.version}` : ""}`;
/** Admin › Skills' search and kind in its address. */
const skillsQuery = (v: { q?: string; skillKind?: string; skillSort?: string }) => {
  const parts = [v.q?.trim() ? `q=${encodeURIComponent(v.q)}` : "", v.skillKind ? `kind=${v.skillKind}` : "", v.skillSort === "updated" ? "sort=updated" : ""].filter(Boolean);
  return parts.length ? `?${parts.join("&")}` : "";
};
export const href = (r: Route): string => {
  switch (r.page) {
    case "home": return "#/";
    case "search": return searchHref(r);
    case "library": return searchHref(listOf(r), "#/patterns");
    case "standards": return searchHref(listOf(r), "#/standards");
    case "catalog": return `${listsPath("#/", r)}${r.q?.trim() ? `?q=${encodeURIComponent(r.q)}` : ""}`;
    case "guide": return "#/guide";
    case "mine": return "#/mine";
    case "requests": return `#/requests${requestsQuery(r)}`;
    case "admin": return r.section === "code" ? codeHref(r) : r.section === "lists" ? listsPath("#/admin/", r)
      : r.section === "skills" ? `#/admin/skills${r.id ? `/${r.id}` : ""}${skillsQuery(r)}` : `#/admin/${r.section}`;
    case "standard": return r.tab === "json" ? `#/s/${r.id}/edit` : r.tab === "skills" ? `#/s/${r.id}/skills${skillTail(r)}` : `#/s/${r.id}/${r.tab}${r.item ? `/${r.item}` : ""}`;
    case "process": return r.tab === "json" ? `#/p/${r.id}/edit` : r.tab === "skills" ? `#/p/${r.id}/skills${skillTail(r)}` : `#/p/${r.id}/${r.tab}${r.item ? `/${r.item}` : ""}`;
    case "edit-process": return `#/p/${r.id}/edit${r.item ? `/${r.item}` : ""}`;
    case "edit-standard": return `#/s/${r.id}/edit${r.item ? `/${r.item}` : ""}`;
    case "group": return `#/${r.kind}/${r.id}`;
    case "pillar": case "tribe": case "domain": return `#/${r.page}/${r.id}`;
    case "architecture": return `#/architecture/${r.id}`;
    case "services": {
      const q = [r.q?.trim() ? `q=${encodeURIComponent(r.q)}` : "", r.team ? `team=${encodeURIComponent(r.team)}` : "", r.at && r.at > 1 ? `page=${r.at}` : "",
        r.size && SEARCH_SIZES.includes(r.size) ? `size=${r.size}` : ""].filter(Boolean).join("&");
      return `#/services${q ? `?${q}` : ""}`;
    }
    case "service": return `#/service/${r.id}`;
    case "nowhere": return r.hash;
  }
};
/**
 * Goes to a page of the app. With unsaved edits that would be lost, it asks first. With
 * `replace` the address changes without a new entry in the browser's history: for what is not
 * a step forward, such as a step that got another id.
 */
/**
 * The right address of a page of the lists when the one typed or followed is not it: a list asked
 * of the wrong place (`#/teams/tools`, `#/tools/teams/dns-team`, `#/admin/tools/pillars/x`), an
 * unknown list (`#/admin/teams/bogus`: the place, which opens on its first list) and the older
 * addresses (`#/catalog…`, `#/admin/lists…`). Null when the address is already right or not one of
 * the lists, so that replacing it once never leads to another replacement.
 */
export function correctedListsAddress(hash: string): string | null {
  const r = parse(hash);
  // a service asked of Teams or Tools (`#/teams/services/x`) is the page of that service
  const asList = (r.page === "service" || r.page === "services") && /^#\/((teams|tools|catalog)(\/|$)|services\/)/.test(hash);
  if (r.page !== "catalog" && !(r.page === "admin" && r.section === "lists") && !asList) return null;
  const right = href(r);
  return right === hash ? null : right;
}
/**
 * The right address for one written with the older words: the list of patterns as `#/processes`,
 * `type=process` and the tag's filter as `pattern=` in a search or a list, and every older address
 * of the lists (`correctedListsAddress`, also `#/tools/patterns/…`). Null when the address is
 * right already, so that a correction is never corrected again.
 */
export function correctedAddress(hash: string, here: { noArchitectures?: boolean } = {}): string | null {
  // capitals, percent-encoding, a trailing slash, a query where none is taken: the address as it is read
  const canon = canonicalHash(hash);
  if (canon !== hash) return correctedAddress(canon, here) ?? canon;
  // the Skills tab names its file and version one way only (`/skills/skill` is `/skills`)
  if (/^#\/[ps]\/[a-z0-9-]+\/skills\//.test(hash)) { const right = href(parse(hash)); if (right !== hash) return right; }
  // an installation without architectures has no such list for readers: its address is Tools
  if (here.noArchitectures) {
    const r = parse(hash);
    if (r.page === "catalog" && r.list === "patterns") return "#/tools";
  }
  const lists = correctedListsAddress(hash);
  if (lists) return lists;
  // a reader's page with a word for a tab it does not have (`#/p/x/checklist`): the tab it means, or the first
  if (/^#\/[ps]\/[a-z0-9-]+\/[^/?#]+/.test(hash) && !/^#\/[ps]\/[a-z0-9-]+\/(edit|json)(\/|$)/.test(hash)) {
    const right = href(parse(hash));
    if (right !== hash && !/^#\/[ps]\/[a-z0-9-]+\/(flow|list|feedback|skills|doc)(\/[A-Za-z0-9-]+)?$/.test(hash)) return right;
  }
  // `#/patterns/` and `#/patterns/<anything>` open the list too and are put right like `#/processes/…`;
  // `#/architectures/<id>` (and a slash after an architecture's id) is its page
  const older = /^#\/processes(\/|\?|$)/.test(hash) || /^#\/patterns\//.test(hash) || /^#\/architectures\/[a-z0-9-]+\/?$/.test(hash) || /^#\/architecture\/[a-z0-9-]+\/$/.test(hash)
    || (/^#\/(search|patterns|standards)\?/.test(hash) && /[?&](pattern=|type=([^&]*,)?process(,|&|$))/.test(hash))
    || /^#\/requests\?(.*&)?kind=process(&|$)/.test(hash);
  if (!older) return null;
  const right = href(parse(hash));
  return right === hash ? null : right;
}
export const go = (r: Route, opts: { replace?: boolean } = {}) => { void moveTo(href(r), opts.replace); };
/**
 * Puts the address the browser shows now in today's words, in place (never a new entry of the
 * history). Worked out from the address itself, not from a route read earlier: the address may
 * have moved on since.
 */
export function correctAddressInPlace(here: { noArchitectures?: boolean } = {}): void {
  const right = correctedAddress(location.hash, here);
  if (right) void moveTo(right, true);
}

/**
 * What the browser tab says for a page: the view first (a tab of a document that is not its first,
 * the entry of a list, a search), then the thing it belongs to, the portal's name (Admin › Theming)
 * last, so that tabs and the history can be told apart.
 */
export interface TitleNames {
  process?: string; standard?: string; group?: string; service?: string; loading?: boolean;
  /** The entry chosen in Teams, Tools or Admin's lists; the skill open in Admin › Skills. */
  entry?: string;
  /** Whether the person may change the document of an editing address ("Editing …" only then). */
  canEdit?: boolean;
  /** The person may not open Admin. */
  noAccess?: boolean;
}
const TAB_TITLE: Record<string, string> = { list: "Checklist", feedback: "Feedback", skills: "Skills" };
const searched = (q: string | undefined, what: string) => (q?.trim() ? `“${q.trim()}” · ${what}` : what);
export function pageTitle(r: Route, names: TitleNames = {}, app = portalName()): string {
  const APP = app;
  const of = (name: string | undefined, missing: string) => name ?? (names.loading ? "" : missing);
  const doc = (name: string | undefined, missing: string, tab: string, file?: string) => {
    const it = of(name, missing);
    if (!name) return it;
    const view = tab === "skills" && file === "review" ? "Review agent" : TAB_TITLE[tab];
    return view ? `${view} · ${it}` : it;
  };
  let here = "";
  switch (r.page) {
    case "home": here = ""; break;
    case "search": here = searched(r.q, "Search"); break;
    case "library": here = searched(r.q, "Patterns"); break;
    case "standards": here = searched(r.q, "Standards"); break;
    case "catalog": here = names.entry ? `${names.entry} · ${PLACE_WORD[placeOfView(r)]}` : searched(r.q, PLACE_WORD[placeOfView(r)]); break;
    case "services": here = searched(r.q, "Services"); break;
    case "service": here = of(names.service, "Service not found"); break;
    case "guide": here = "Guide"; break;
    case "mine": here = "My responsibilities"; break;
    case "requests": here = "Requests"; break;
    case "admin": here = names.noAccess ? "Admin · no access"
      : r.section === "lists" ? `${names.entry ? `${names.entry} · ` : ""}${PLACE_WORD[placeOfView(r)]} · Admin`
      : r.section === "skills" ? `${names.entry ? `${names.entry} · ` : ""}Skills · Admin`
      : r.section !== "code" ? `${r.section.slice(0, 1).toUpperCase()}${r.section.slice(1)} · Admin`
      : `${r.file ? `${r.file.split("/").pop()} · ` : ""}Code map · Admin`; break;
    case "process": here = doc(names.process, "Pattern not found", r.tab); break;
    case "standard": here = doc(names.standard, "Standard not found", r.tab, r.file); break;
    // "Editing …" only for whoever may change it: anybody else gets the reader's page, saying so
    case "edit-process": here = names.process ? (names.canEdit === false ? names.process : `Editing ${names.process}`) : of(undefined, "Pattern not found"); break;
    case "edit-standard": here = names.standard ? (names.canEdit === false ? names.standard : `Editing ${names.standard}`) : of(undefined, "Standard not found"); break;
    case "group": here = of(names.group, `${r.kind === "team" ? "Team" : r.kind === "platform" ? "Platform" : "Practice"} not found`); break;
    case "pillar": case "tribe": case "domain": here = of(names.group, `${r.page === "pillar" ? "Pillar" : r.page === "tribe" ? "Tribe" : "Domain"} not found`); break;
    case "architecture": here = of(names.group, "Architecture not found"); break;
    case "nowhere": here = "Address not found"; break;
  }
  return here ? `${here} · ${APP}` : APP;
}

/** Where an uploaded icon (of a tool or a language) is served. */
export const iconUrl = (id: string) => `/api/icons/${encodeURIComponent(id)}`;
/** Uploads an icon (the image's bytes as they are); the answer's `id` is what a tool or language names. */
export async function uploadIcon(file: Blob): Promise<{ id: string; contentType: string; width: number; height: number }> {
  let res: Response;
  try {
    res = await fetch("/api/icons", { method: "POST", headers: changeHeaders(file.type || "application/octet-stream"), body: file });
  } catch {
    throw new ApiError(0, unreachableMessage("POST"));
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401) { window.dispatchEvent(new Event(SIGNED_OUT)); throw new ApiError(401, "You are signed out. Sign in again, then repeat what you were doing."); }
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `The portal could not do that (answer ${res.status}). Try again in a moment.`);
  return data;
}

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = document.createElement("textarea");
    ta.value = text; document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

/**
 * Fetches a skill's file (`/api/skills/<id>/download?version=N`, which the server counts once) and
 * saves it under the name the server gives. A failure is thrown as a sentence: signed out (and the
 * signed-out dialog), no longer there, or the server failing; nothing is saved then.
 */
export async function fetchDownload(url: string, what: string): Promise<void> {
  let res: Response;
  try { res = await fetch(url, { credentials: "same-origin", headers: { "X-Requested-With": "process-manager" } }); } catch {
    throw new ApiError(0, unreachableMessage("GET"));
  }
  if (res.status === 401) { window.dispatchEvent(new Event(SIGNED_OUT)); throw new ApiError(401, "You are signed out. Sign in again, then download it."); }
  if (res.status === 404) throw new ApiError(404, `This ${what} is no longer published, or that version does not exist. Reload the page to see what there is now.`);
  if (!res.ok) throw new ApiError(res.status, `The portal could not give the file (answer ${res.status}). Try again in a moment.`);
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "SKILL.md";
  saveBlob(name, await res.blob());
}
function saveBlob(name: string, blob: Blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
