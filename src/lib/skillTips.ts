// "To make the skill better": what a pattern or standard could say so that the skill generated
// from it (server/internal/skills/generate.go) helps an AI assistant more. Every tip stands on a
// line the generator writes only when the field is there; none blocks saving or publishing, and
// none is a problem: tips are neither the checker's "to fix" nor its "suggestions".

import type { Process, Standard } from "../types";

export interface SkillTip {
  /** Stable while the document changes: a tip keeps its place in the list. */
  key: string;
  /** The checker's kind of path, for going to the field the same way the checker does. */
  path: string;
  /** Where it is, in words: "Summary", "Step 3 “Raise the request”", "SEC-LOG-02 “Mask secrets”". */
  where: string;
  /** What is missing and what an assistant loses by it: the sentence of its group, the same for every tip of it. */
  text: string;
  /** Its group: what is missing ("out" a result, "why" a reason…), one of `TIP_GROUPS`. */
  group: TipGroup;
}

/**
 * The kinds of tips, in the order they help the skill most: what the assistant needs to act first
 * (when to use the skill, the exact actions, how to tell a step worked), the rest after. The review
 * agent's (`agent`) come last, under a heading of their own. `text` is said once for the group; its
 * tips are the places it applies to.
 */
export const TIP_GROUPS = {
  summary: { agent: false, text: "The summary is too short to tell an assistant when to use the skill: say in a sentence or two what it is for." },
  ins: { agent: false, text: "No exact actions on these steps of the person’s own: the assistant has to guess how to do them." },
  out: { agent: false, text: "No result on these steps of the person’s own: the assistant cannot check that a step worked before going on." },
  url: { agent: false, text: "Done in a tool, but with no link to the place in it: the assistant cannot send the person straight there." },
  pre: { agent: false, text: "These prerequisites say nothing about what to do when they are missing: choose the pattern that provides one, or add a link where to get it, so the assistant can help the person get it." },
  lead: { agent: false, text: "No typical lead time, and no step says how long it takes: the assistant cannot tell the person how long to wait." },
  how: { agent: false, text: "No steps to comply: the assistant knows the rule but not how to meet it, and the review agent has no fix to suggest." },
  why: { agent: false, text: "No reason why: the assistant cannot explain the rule, or judge a case it does not quite fit." },
  ex: { agent: false, text: "No good or bad example: an assistant writes code that meets a rule far more reliably when it has seen one." },
  scope: { agent: false, text: "No scope: the assistant cannot tell which work the standard is about, and applies it everywhere or nowhere." },
  look: { agent: true, text: "No signs of a violation: the review agent does not check these in pull requests. Say what a reviewer should look for, or choose another way each is checked." },
  files: { agent: true, text: "If one of these is about some files only, name them, and the review agent looks only there; left empty, it looks in every changed file, which suits most rules." },
} as const;
export type TipGroup = keyof typeof TIP_GROUPS;

/** Where each tip leads, in the screen's words: what it is about and the field it goes to. The Guide lists them from here. */
export const TIP_WHERE: Record<TipGroup, { of: "pattern" | "standard" | "both"; field: string }> = {
  summary: { of: "both", field: "Summary, under About" },
  ins: { of: "pattern", field: "Exactly what to do, on the step" },
  out: { of: "pattern", field: "Result, on the step" },
  url: { of: "pattern", field: "Link, on the step" },
  pre: { of: "pattern", field: "the prerequisite’s pattern or its link, under Before you start" },
  lead: { of: "pattern", field: "Typical lead time, under About" },
  how: { of: "standard", field: "Steps to comply, on the requirement" },
  why: { of: "standard", field: "Why, on the requirement" },
  ex: { of: "standard", field: "Good examples and Bad examples, on the requirement" },
  scope: { of: "standard", field: "Scope, under About" },
  look: { of: "standard", field: "Signs of a violation in a pull request, under For reviewers" },
  files: { of: "standard", field: "Files, under For reviewers" },
};

const tip = (group: TipGroup, key: string, path: string, where: string): SkillTip => ({ key, path, where, group, text: TIP_GROUPS[group].text });

/** A summary shorter than this many words tells an assistant too little about when to use the skill. */
export const SHORT_SUMMARY_WORDS = 8;

const words = (s: unknown) => (typeof s === "string" ? s.trim().split(/\s+/).filter(Boolean).length : 0);
const has = (s: unknown) => typeof s === "string" && s.trim() !== "";
const filled = (list: unknown) => Array.isArray(list) && list.some(has);
const named = (what: string, n: number, title: unknown) => `${what} ${n}${has(title) ? ` “${(title as string).trim()}”` : " (no name yet)"}`;

/**
 * The tips for a pattern. Each is something the person can do on the editing screen and that
 * makes the skill say more; what depends on another document (a sub-pattern without a skill) is
 * not a tip.
 */
export function patternTips(p: Process): SkillTip[] {
  const out: SkillTip[] = [];
  const steps = Array.isArray(p.steps) ? p.steps : [];
  // the front matter's description is "Follow the company pattern “…”: <summary> Use when …"
  if (words(p.summary) < SHORT_SUMMARY_WORDS) out.push(tip("summary", "summary", "summary", "Summary"));
  // "- Typical lead time: …" only with a lead time; a step's duration is said on its own line
  if (!has(p.estimatedDuration) && !steps.some((s) => has(s?.duration))) out.push(tip("lead", "lead", "estimatedDuration", "Typical lead time"));
  (Array.isArray(p.prerequisites) ? p.prerequisites : []).forEach((q, i) => {
    // "If missing: follow the pattern …" or the link, only when one of them is given
    if (!has(q?.processId) && !has(q?.url)) out.push(tip("pre", `pre:${i}`, `prerequisites[${i}].processId`, named("Prerequisite", i + 1, q?.title)));
  });
  steps.forEach((s, i) => {
    const where = named("Step", i + 1, s?.title);
    const mine = s?.actor === "me";
    // a decision is answered by its branches, a wait is waited for: neither has actions or a result
    const acted = mine && s?.type !== "decision" && s?.type !== "wait";
    // the exact actions are written only for the person's own steps
    if (acted && s?.type !== "subprocess" && s?.type !== "service" && !filled(s?.instructions)) out.push(tip("ins", `ins:${s?.id ?? i}`, `steps[${i}].instructions`, where));
    // "in <tool>" with no "Open: <link>", on a step the assistant helps the person do
    if (acted && s?.type !== "subprocess" && has(s?.tool) && !has(s?.url)) out.push(tip("url", `url:${s?.id ?? i}`, `steps[${i}].url`, where));
    // "- Result: …" lets the assistant check that the step worked
    if (acted && !has(s?.outcome)) out.push(tip("out", `out:${s?.id ?? i}`, `steps[${i}].outcome`, where));
  });
  return out;
}

/** The tips for a standard: for its skill and for its review agent (`TIP_GROUPS[group].agent`). */
export function standardTips(s: Standard): SkillTip[] {
  const out: SkillTip[] = [];
  if (words(s.summary) < SHORT_SUMMARY_WORDS) out.push(tip("summary", "summary", "summary", "Summary"));
  // "- Scope: …" only with a scope
  if (!has(s.scope)) out.push(tip("scope", "scope", "scope", "Scope"));
  // no tip for an exception pattern: without one the skill says "Ask <team>", a whole instruction,
  // and most standards have none to name
  (Array.isArray(s.requirements) ? s.requirements : []).forEach((r, i) => {
    const where = has(r?.id) ? `${r.id}${has(r?.title) ? ` “${r.title.trim()}”` : ""}` : named("Requirement", i + 1, r?.title);
    const key = (k: string) => `${k}:${r?.id ?? i}`;
    // "Why: …"
    if (!has(r?.rationale)) out.push(tip("why", key("why"), `requirements[${i}].rationale`, where));
    // "How to comply:" and, in the review agent, "Suggest as the fix: …"
    if (!filled(r?.guidance)) out.push(tip("how", key("how"), `requirements[${i}].guidance`, where));
    // "Good:" and "Bad:" code blocks
    if (!filled(r?.examples?.good) && !filled(r?.examples?.bad)) out.push(tip("ex", key("ex"), `requirements[${i}].examples.good`, where));
    const look = r?.review?.lookFor;
    // no signs: the review agent lists it under "Not checked in this review"
    if (!filled(look)) out.push(tip("look", key("look"), `requirements[${i}].review.lookFor`, where));
    // signs, but no "Files:" line: the agent looks at every changed file, which is often right, so
    // the tip is worded as optional (as the field's hint, "Leave empty for all files")
    else if (!filled(r?.review?.paths)) out.push(tip("files", key("files"), `requirements[${i}].review.paths`, where));
  });
  return out;
}

export interface TipGroupShown {
  group: TipGroup;
  /** Said once for the group. */
  text: string;
  /** For the review agent, under its own heading. */
  agent: boolean;
  /** The places it applies to, in the order of the document. */
  tips: SkillTip[];
}

/** The tips by what is missing, in the order of `TIP_GROUPS`: the skill's first, then the review agent's. */
export function groupTips(tips: SkillTip[]): TipGroupShown[] {
  return (Object.keys(TIP_GROUPS) as TipGroup[])
    .map((group) => ({ group, text: TIP_GROUPS[group].text, agent: TIP_GROUPS[group].agent, tips: tips.filter((t) => t.group === group) }))
    .filter((g) => g.tips.length > 0)
    .sort((a, b) => Number(a.agent) - Number(b.agent));
}

/** How many groups are open before "Show all": so that the skill starts on the first screen. */
export const TIP_GROUPS_SHOWN = 3;

/** How many places a group of tips shows before "and N more", whatever the size of the document. */
export const TIP_PLACES_SHOWN = 4;

/** The places a group shows, and how many more it holds ("and 57 more"); all of them once opened. */
export function placesOf<T>(places: T[], open: boolean): { shown: T[]; more: number } {
  if (open || places.length <= TIP_PLACES_SHOWN + 1) return { shown: places, more: 0 };
  return { shown: places.slice(0, TIP_PLACES_SHOWN), more: places.length - TIP_PLACES_SHOWN };
}

/** How the switch names the workbench: "The skill · 3 tips", "The skill" when there is none. */
export const workbenchLabel = (tips: number): string => (tips ? `The skill · ${tips} ${tips === 1 ? "tip" : "tips"}` : "The skill");

const OPEN_KEY = "pm:open-skill";
/** "Improve this skill" on the Skills tab: the editing screen that opens next starts on the workbench. */
export function askForWorkbench(kind: string, id: string): void {
  try { sessionStorage.setItem(OPEN_KEY, `${kind}/${id}`); } catch { /* the readers' view opens instead */ }
}
/** Whether the editing screen of this document was asked to open on the workbench; asked once. */
export function takeWorkbenchRequest(kind: string, id: string): boolean {
  try {
    const want = sessionStorage.getItem(OPEN_KEY);
    if (want !== `${kind}/${id}`) return false;
    sessionStorage.removeItem(OPEN_KEY);
    return true;
  } catch { return false; }
}

/**
 * Why a skill is withdrawn and what that means for engineers, from the document it was made from
 * as the person sees it (a skill withdrawn because its document is a draft again is shown only to
 * those who may see that draft, so naming the draft tells nobody anything new). `doc` undefined:
 * the document is gone.
 */
export function withdrawnWords(sourceKind: "process" | "standard", doc: { title?: string; status?: string } | undefined): string {
  const noun = sourceKind === "process" ? "pattern" : "standard";
  const gone = "Engineers can no longer find or download this skill";
  if (!doc) return `The ${noun} it was made from was deleted. ${gone}. The last version is kept for reference.`;
  const name = doc.title?.trim() ? `“${doc.title.trim()}”` : `The ${noun}`;
  if (doc.status === "deprecated") return `${name} was retired. ${gone}; it comes back if the ${noun} is brought back.`;
  return `${name} was unpublished and is a draft again. ${gone}; it comes back when the ${noun} is published.`;
}

/** The line under the list of skills: "1 of these is withdrawn: …". */
export function withdrawnCount(n: number): string {
  return n === 1
    ? "1 of these is withdrawn: engineers can no longer find or download it."
    : `${n} of these are withdrawn: engineers can no longer find or download them.`;
}
