/**
 * The names and descriptions of fields, for the whole app: a field's name is its label alone; its
 * hint (the label's `em`, hidden from the name) and its problem are its description, each said once.
 *
 * - `installFieldNames` (once, when the app starts) ties every hint to its control through
 *   `aria-describedby`, whatever drew the field (`Field`, or a field of its own with a `.field-label`).
 * - `describeProblem` / `clearProblem` add a checker's problem to a field's description; the words
 *   are drawn for the eye by CSS (`data-problem`) and kept for screen readers in one hidden pool.
 */

const add = (el: Element, id: string) => {
  const ids = (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
  if (!ids.includes(id)) el.setAttribute("aria-describedby", [...ids, id].join(" "));
};
const drop = (el: Element, id: string) => {
  const ids = (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter((x) => x && x !== id);
  if (ids.length) el.setAttribute("aria-describedby", ids.join(" ")); else el.removeAttribute("aria-describedby");
};

const CONTROL = "input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea, [contenteditable=true], [role=textbox]";
let hintN = 0;
/** Ties the hints inside `root` to their controls. */
export function linkHints(root: ParentNode = document) {
  for (const em of root.querySelectorAll<HTMLElement>(".field-label > em[aria-hidden]")) {
    const label = em.parentElement!;
    const forId = label.getAttribute("for");
    const control = (forId ? document.getElementById(forId) : null) ?? label.closest(".field")?.querySelector<HTMLElement>(CONTROL) ?? null;
    if (!control) continue;
    if (!em.id) em.id = `field-hint-${++hintN}`;
    add(control, em.id);
  }
}

let pool: HTMLElement | null = null;
const problemId = new WeakMap<Element, string>();
let problemN = 0;
/** Adds a problem to a field's description (once: the same words are kept, new words replace them). */
export function describeProblem(el: Element, text: string) {
  if (!pool) { pool = document.createElement("div"); pool.hidden = true; pool.id = "field-problems"; document.body.appendChild(pool); }
  let id = problemId.get(el);
  let note = id ? document.getElementById(id) : null;
  if (!note) { id = `field-problem-${++problemN}`; problemId.set(el, id); note = document.createElement("span"); note.id = id; pool.appendChild(note); }
  if (note.textContent !== text) note.textContent = text;
  add(el, id!);
}
/** Takes a field's problem out of its description. */
export function clearProblem(el: Element) {
  const id = problemId.get(el);
  if (!id) return;
  drop(el, id);
  document.getElementById(id)?.remove();
  problemId.delete(el);
}

let installed = false;
/** Keeps every hint tied to its control while the app draws. */
export function installFieldNames() {
  if (installed || typeof document === "undefined") return;
  installed = true;
  let queued = false;
  const later = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; linkHints(); }); };
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true });
  later();
}
