import { compareNames } from "./order";
import type { Catalog, Process, Service } from "../types";
import { plainOfHtml } from "./richText";
import { otherNames } from "./paths";

/**
 * Services: what a team does for others on request, found and read in the place Services
 * (`#/services`, `#/service/:id`), requested through its request form, and requested by a step
 * of a process (a step of the kind "service"). The pure parts of those pages live here.
 */

/** The words of a service's button: its own, else "Request this service" (the server's `docs.DefaultFormLabel`). */
export const DEFAULT_FORM_LABEL = "Request this service";
export const formWords = (s: Pick<Service, "formLabel">) => (s.formLabel?.trim() ? s.formLabel.trim() : DEFAULT_FORM_LABEL);
/** Who changes a service, said to the Owners of the team that performs it (they cannot themselves). */
export const SERVICE_CHANGED_BY = "Your team performs this service, but only people who manage the lists can change it: its description, its form and the team. An admin of the portal can tell you who they are.";
export const SERVICES_CHANGED_BY = "Your team performs these services, but only people who manage the lists can change them: their descriptions, forms and team. An admin of the portal can tell you who they are.";
/** What a screen reader says for a service's button: its words, which service, and that it opens a new tab. */
export const formName = (s: Pick<Service, "formLabel" | "name">) => `${formWords(s)}: ${s.name?.trim() || "a service"}, opens in a new tab`;

/** A service of the lists; undefined for an id the lists do not have. */
export const serviceOf = (c: Pick<Catalog, "services">, id: string | undefined): Service | undefined =>
  id ? (c.services ?? []).find((s) => s.id === id) : undefined;

/** The services a team performs, by name. */
export const servicesOfTeam = (c: Pick<Catalog, "services">, team: string): Service[] =>
  (c.services ?? []).filter((s) => s.team === team).sort((a, b) => compareNames(a.name, b.name));

/** A service's other names ("DNS change"), trimmed, without empty ones. */
export const serviceOtherNames = (s: Pick<Service, "alsoCalled">): string[] => otherNames(s);

/** The words a service is found by: its name, its other names, summary, the team that performs it and the words of its description. */
export function serviceWords(c: Pick<Catalog, "teams">, s: Service): string {
  const team = c.teams.find((t) => t.id === s.team)?.name ?? s.team ?? "";
  return `${s.name} ${otherNames(s).join(" ")} ${s.summary ?? ""} ${team} ${plainOfHtml(s.description)}`.toLowerCase();
}

/**
 * The services the list shows: every word searched for starts a word of the service (in any
 * order), of the team chosen if one is; by name.
 */
export function findServices(c: Pick<Catalog, "teams" | "services">, q: string | undefined, team?: string): Service[] {
  const words = (q ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return (c.services ?? [])
    .filter((s) => !team || s.team === team)
    .filter((s) => { const starts = wordsOf(serviceWords(c, s)); return words.every((w) => forms(w).some((f) => starts.some((t) => t.startsWith(f)))); })
    // those found by their name or other names first, then those found only by their team; by name in each
    .sort((a, b) => Number(!byName(a)) - Number(!byName(b)) || compareNames(a.name, b.name));
  function byName(s: Service): boolean {
    if (!words.length) return true;
    const starts = wordsOf([s.name, ...(s.alsoCalled ?? [])].join(" ").toLowerCase());
    return words.some((w) => forms(w).some((f) => starts.some((t) => t.startsWith(f))));
  }
}

const wordsOf = (text: string) => text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * Whether every word typed starts a word of `text` (any order, capitals do not count): the one
 * compare of the choosers that find an entry by the names people use (a service, an architecture).
 */
export function findsWords(q: string, text: string): boolean {
  const words = q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const starts = wordsOf(text.toLowerCase());
  return words.every((w) => forms(w).some((f) => starts.some((t) => t.startsWith(f))));
}

/**
 * A word searched for and its stem without a common ending, so that "cache" finds "caching" and
 * "requests" finds "request": each is matched at the start of a word ("port" finds "portal", not
 * "support"). A service's other names ("pentest") are words of it as its name is.
 */
function forms(w: string): string[] {
  const out = [w];
  for (const end of ["ing", "ion", "es", "ed", "s", "e"]) if (w.length > end.length + 3 && w.endsWith(end)) out.push(w.slice(0, -end.length));
  return out;
}

/** The teams that perform at least one service, by name: the choice of team on the list (shown once there are two or more). */
export function serviceTeams(c: Pick<Catalog, "teams" | "services">): { id: string; name: string; count: number }[] {
  const count = new Map<string, number>();
  for (const s of c.services ?? []) if (s.team) count.set(s.team, (count.get(s.team) ?? 0) + 1);
  return [...count].map(([id, n]) => ({ id, name: c.teams.find((t) => t.id === id)?.name ?? id, count: n })).sort((a, b) => compareNames(a.name, b.name));
}

/**
 * Where a service is used: the published processes (retired ones too, marked as such) with the
 * steps that request it. Never a draft: what is not published is not shown here, even to those who
 * may see it elsewhere.
 */
export function serviceUses(processes: Process[], id: string): { process: Process; steps: { id: string; title: string; number: number }[]; retired: boolean }[] {
  return processes
    .filter((p) => (p.status ?? "active") !== "draft" && Array.isArray(p.steps))
    .map((p) => ({
      process: p,
      retired: p.status === "deprecated",
      steps: p.steps.map((s, i) => ({ s, i })).filter(({ s }) => s && s.service === id).map(({ s, i }) => ({ id: s.id, title: s.title, number: i + 1 })),
    }))
    .filter((u) => u.steps.length > 0)
    .sort((a, b) => Number(a.retired) - Number(b.retired) || compareNames(a.process.title, b.process.title));
}

/**
 * The list's search as the address may hold it, without a team that performs no service (removed,
 * mistyped, an old link): as every other filter of the app drops a value that no longer exists.
 * Null when nothing is to drop.
 */
export function knownServicesView(c: Pick<Catalog, "teams" | "services">, v: { q?: string; team?: string }): { q?: string; team?: string } | null {
  if (!v.team || serviceTeams(c).some((t) => t.id === v.team)) return null;
  return v.q ? { q: v.q } : {};
}

/** Who a service box asks: "the DNS team" for a name that ends in "team", else the name as it is ("Cyber Security"). */
export const askWho = (team: string): string => (/\bteam$/i.test(team.trim()) && !/^the\b/i.test(team.trim()) ? `the ${team.trim()}` : team.trim());

/** The headings an empty description of a service is offered to start with (Admin › Services): those every sample service uses. */
export const USUAL_HEADINGS = "<h3>What you get</h3><p></p><h3>What to prepare</h3><p></p><h3>How long it takes</h3><p></p>";

/** What goes under one of the usual headings, as the quiet prompt of its empty paragraph in the editor; "" under any other. */
export function headingPrompt(heading: string): string {
  return ({
    "what you get": "What people get when it is done…",
    "what to prepare": "What people need to have ready before they ask…",
    "how long it takes": "How long it usually takes…",
  } as Record<string, string>)[heading.trim().toLowerCase()] ?? "";
}
