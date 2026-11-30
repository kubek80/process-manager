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
  /** Where it is, in words: "About", "Step 3 “Raise the request”", "SEC-LOG-02 “Mask secrets”". */
  where: string;
  /** What is missing and what an assistant loses by it, in a sentence. */
  text: string;
}

/** A summary shorter than this many words tells an assistant too little about when to use the skill. */
export const SHORT_SUMMARY_WORDS = 8;

const words = (s: unknown) => (typeof s === "string" ? s.trim().split(/\s+/).filter(Boolean).length : 0);
const has = (s: unknown) => typeof s === "string" && s.trim() !== "";
const filled = (list: unknown) => Array.isArray(list) && list.some(has);
const named = (what: string, n: number, title: unknown) => `${what} ${n}${has(title) ? ` “${(title as string).trim()}”` : " (no name yet)"}`;

/**
 * The tips for a pattern. `skilled`: the ids of the patterns that have a skill now (published and
 * in use), for a sub-pattern step to hand over to.
 */
export function patternTips(p: Process, skilled: ReadonlySet<string>): SkillTip[] {
  const out: SkillTip[] = [];
  const steps = Array.isArray(p.steps) ? p.steps : [];
  // the front matter's description is "Follow the company pattern “…”: <summary> Use when …"
  if (words(p.summary) < SHORT_SUMMARY_WORDS)
    out.push({ key: "summary", path: "summary", where: "About", text: "The summary is too short to tell an assistant when to use this skill: say in a sentence or two what the person gets at the end." });
  // "- Typical lead time: …" only with a lead time; a step's duration is said on its own line
  if (!has(p.estimatedDuration) && !steps.some((s) => has(s?.duration)))
    out.push({ key: "lead", path: "estimatedDuration", where: "About", text: "No typical lead time, and no step says how long it takes: the assistant cannot tell the person how long to wait." });
  (Array.isArray(p.prerequisites) ? p.prerequisites : []).forEach((q, i) => {
    // "If missing: follow the pattern …" or the link, only when one of them is given
    if (!has(q?.processId) && !has(q?.url))
      out.push({ key: `pre:${i}`, path: `prerequisites[${i}].processId`, where: named("Prerequisite", i + 1, q?.title), text: "Says nothing about what to do when it is missing: name the pattern that provides it, or a link, so the assistant can help the person get it." });
  });
  steps.forEach((s, i) => {
    const where = named("Step", i + 1, s?.title);
    const mine = s?.actor === "me";
    // the exact actions are written only for the person's own steps
    if (mine && s?.type !== "subprocess" && s?.type !== "service" && s?.type !== "wait" && !filled(s?.instructions))
      out.push({ key: `ins:${s?.id ?? i}`, path: `steps[${i}].instructions`, where, text: "One of the person’s own steps has no exact actions: the assistant has to guess how to do it." });
    // "in <tool>" with no "Open: <link>", on a step the assistant helps the person do
    if (mine && s?.type !== "subprocess" && has(s?.tool) && !has(s?.url))
      out.push({ key: `url:${s?.id ?? i}`, path: `steps[${i}].url`, where, text: "Done in a tool, but with no link to the place in it: the assistant cannot send the person straight there." });
    // "- Result: …" lets the assistant check that the step worked
    if (mine && !has(s?.outcome))
      out.push({ key: `out:${s?.id ?? i}`, path: `steps[${i}].outcome`, where, text: "No result for one of the person’s own steps: the assistant cannot check that the step worked before going on." });
    // "This step is the pattern “…”, which has no skill at the moment: ask the person how to do it."
    if (s?.type === "subprocess" && has(s?.subProcessId) && !skilled.has(s.subProcessId as string))
      out.push({ key: `sub:${s?.id ?? i}`, path: `steps[${i}].subProcessId`, where, text: "The pattern this step stands for has no skill now (it is a draft, retired or has no steps): the assistant has nothing to hand over to and must ask the person." });
  });
  return out;
}

/** The tips for a standard: for its skill and for its review agent. */
export function standardTips(s: Standard): SkillTip[] {
  const out: SkillTip[] = [];
  if (words(s.summary) < SHORT_SUMMARY_WORDS)
    out.push({ key: "summary", path: "summary", where: "About", text: "The summary is too short to tell an assistant when the standard applies: say in a sentence or two what it protects or achieves." });
  // "- Scope: …" only with a scope
  if (!has(s.scope))
    out.push({ key: "scope", path: "scope", where: "Scope and exceptions", text: "No scope: the assistant cannot tell which work the standard is about, and applies it everywhere or nowhere." });
  // "Follow the pattern …" for exceptions, else only "Ask <team>."
  if (!has(s.exceptionProcessId))
    out.push({ key: "exception", path: "exceptionProcessId", where: "Scope and exceptions", text: "No pattern for asking for an exception: the assistant can only tell the person to ask the issuing team." });
  (Array.isArray(s.requirements) ? s.requirements : []).forEach((r, i) => {
    const where = has(r?.id) ? `${r.id}${has(r?.title) ? ` “${r.title.trim()}”` : ""}` : named("Requirement", i + 1, r?.title);
    const key = (k: string) => `${k}:${r?.id ?? i}`;
    // "Why: …"
    if (!has(r?.rationale))
      out.push({ key: key("why"), path: `requirements[${i}].rationale`, where, text: "No reason why: the assistant cannot explain the rule, or judge a case it does not quite fit." });
    // "How to comply:" and, in the review agent, "Suggest as the fix: …"
    if (!filled(r?.guidance))
      out.push({ key: key("how"), path: `requirements[${i}].guidance`, where, text: "No steps to comply: the assistant knows the rule but not how to meet it, and the review agent has no fix to suggest." });
    // "Good:" and "Bad:" code blocks
    if (!filled(r?.examples?.good) && !filled(r?.examples?.bad))
      out.push({ key: key("ex"), path: `requirements[${i}].examples.good`, where, text: "No good or bad example: an assistant writes code that meets a rule far more reliably when it has seen one." });
    const look = r?.review?.lookFor;
    // no signs: the review agent lists it under "Not checked in this review"
    if (!filled(look))
      out.push({ key: key("look"), path: `requirements[${i}].review.lookFor`, where, text: "No signs of a violation: the review agent does not check it in pull requests. Leave it so only if it cannot be seen in a change." });
    // signs, but no "Files:" line: the agent looks at every changed file
    else if (!filled(r?.review?.paths))
      out.push({ key: key("files"), path: `requirements[${i}].review.paths`, where, text: "No files named for the review: the review agent looks for the signs in every changed file." });
  });
  return out;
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
