import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Alert } from "./Alert";
import {
  ArrowLeft, BookOpen, ChevronDown, ChevronUp, Lightbulb, ChevronRight, CircleAlert, CircleCheck, Crosshair, Flag, GripVertical, Info, Link2, ListChecks, ListTree, MoreHorizontal,
  PanelLeftClose, PanelLeftOpen, PanelRight, Plus, Redo2, Send, ShieldCheck, Sparkles, Trash2, TriangleAlert, Undo2, Users, Workflow, X, type LucideIcon,
} from "lucide-react";
import type { Feedback, Issue } from "../types";
import { type PublishLine, checkerSummary, DELETE_PAUSE, deleteReady, dropBefore, fieldPath, issueField, isExampleIssue, issueText, outlineCollapsed, publishDialogWords, outlineKey, type EditState, type IssueCount, type OutlineEntry } from "../lib/editing";
import { useMe } from "../lib/session";
import { draftAudience } from "../lib/rights";
import { useMedia } from "../lib/media";
import { TOUCH } from "../lib/zoom";
import { focusWhenShown, useFieldMarks } from "../lib/fieldMarks";
import { factsOf, fieldKey, focusSameField, STEP_KEYS, stepKey } from "../lib/stepping";
import { announce } from "../lib/announce";
import { focusSoon } from "../lib/focus";
import { LANE_COLORS, STEP_META } from "../lib/stepMeta";
import type { Notice } from "./EditSession";
import { FeedbackItem, type FeedbackTarget } from "./Feedback";
import { Modal, notify, TypeIcon, unavailable, UnavailableWhy, useLayer } from "./ui";
import "../edit.css";
import { kindNoun } from "../lib/kinds";

/**
 * The editing screen of a process or a standard: a separate full-height screen, visibly not the
 * reader's page. The editing bar on top says what state the document is in and holds the
 * actions (the primary one, Publish, last); below it the outline (left), the fields of what is
 * selected next to it, and what readers will see after them (right): choose, edit, see the result,
 * in that order on the screen and in the page (Tab, screen readers). On a laptop the outline slides
 * over the fields; on a phone the fields slide over too.
 */

/**
 * A group of fields with a heading. With `folded` it can be folded away: folded, it shows
 * `summary` (what is set, in a line) instead of its fields. It opens by itself when `folded`
 * turns false, e.g. when the checker finds a problem in it.
 */
export function EditSection({ title, hint, children, summary, folded }: { title: string; hint?: ReactNode; children: ReactNode; summary?: ReactNode; folded?: boolean }) {
  const id = useId();
  const [open, setOpen] = useState(!folded);
  useEffect(() => { if (folded === false) setOpen(true); }, [folded]);
  if (folded === undefined) {
    return (
      <section className="edit-section" aria-labelledby={id}>
        <h3 id={id}>{title}</h3>
        {hint && <p className="edit-section-hint">{hint}</p>}
        <div className="edit-section-body form">{children}</div>
      </section>
    );
  }
  return (
    <section className={`edit-section fold ${open ? "open" : ""}`} aria-labelledby={id}>
      <h3><button id={id} className="fold-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight size={15} className="fold-chev" aria-hidden="true" /><span>{title}</span>
      </button></h3>
      {!open && summary && <button className="fold-summary" onClick={() => setOpen(true)} tabIndex={-1}>{summary}</button>}
      {open && hint && <p className="edit-section-hint">{hint}</p>}
      {open && <div className="edit-section-body form">{children}</div>}
    </section>
  );
}

/**
 * The delete button of a step or a requirement. It ignores presses for a moment after it appears
 * (the fields of each item are their own, so that is when the selection changed): after a delete
 * the next item is selected under the same pointer, and a second click or Enter must not delete
 * it too.
 */
export function DeleteButton({ label, disabled, onDelete }: { label: string; disabled?: boolean; onDelete: () => void }) {
  const shown = useRef(performance.now());
  // during the pause it looks unavailable, so a press that does nothing is never a mystery
  const [ready, setReady] = useState(false);
  useEffect(() => { const t = setTimeout(() => setReady(true), DELETE_PAUSE); return () => clearTimeout(t); }, []);
  const waiting = !ready && !disabled;
  const why = useId();
  return (
    <>
      <button className={`icon-btn danger ${waiting ? "waiting" : ""}`} title={label} aria-label={label}
        {...unavailable(disabled ? "It is the only one: there must be at least one." : waiting && "Available in a moment.", why).props}
        onClick={() => { if (!disabled && deleteReady(shown.current, performance.now())) onDelete(); }}><Trash2 size={16} /></button>
      <UnavailableWhy id={why} reason={disabled ? "It is the only one: there must be at least one." : waiting && "Available in a moment."} />
    </>
  );
}

/**
 * After a delete: the keyboard goes to the item now selected in the outline (`name`: its name),
 * not left on the delete button of the next one. Nothing happens while the outline is not on screen.
 */
export function focusSelectedInOutline(name?: string) {
  // the selection reaches the outline a moment later (through the address): wait for it, briefly
  let tries = 30;
  const attempt = () => {
    const item = document.querySelector<HTMLElement>('.edit-outline .outline-item[aria-current="true"]');
    const ready = item && (!name || item.textContent?.includes(name));
    if (ready && item.getClientRects().length) return item.focus();
    if (tries-- > 0) requestAnimationFrame(attempt);
  };
  requestAnimationFrame(attempt);
}

/**
 * Going to the item before or after the selected one (a step, a requirement) from the head of its
 * fields: `go` is missing at an end. `to` is the selection it leads to ("steps/<id>").
 */
export interface StepWay { label: string; to?: string; go?: () => void }
export interface Stepper { noun: "step" | "requirement"; prev: StepWay; next: StepWay }
const Stepping = createContext<{ stepper?: Stepper; step: (dir: -1 | 1) => void }>({ step: () => {} });

/** The two arrows beside "Step 3 of 10": quiet, named by where they lead, unavailable (still shown) at the ends. */
function StepArrows() {
  const { stepper, step } = useContext(Stepping);
  if (!stepper) return null;
  const arrow = (dir: -1 | 1) => {
    const way = dir < 0 ? stepper.prev : stepper.next;
    const off = !way.go;
    return (
      <button className={`icon-btn step-arrow ${off ? "off" : ""}`} aria-label={way.label} aria-disabled={off || undefined}
        title={`${way.label}${off ? "" : ` (${dir < 0 ? STEP_KEYS.prev : STEP_KEYS.next})`}`} onClick={() => step(dir)}>
        {dir < 0 ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>
    );
  };
  return <span className="step-arrows" role="group" aria-label={stepper.noun === "step" ? "Go through the steps" : "Go through the requirements"}>{arrow(-1)}{arrow(1)}</span>;
}

/** The heading of the fields panel: what is selected, and what can be done with it as a whole. */
export function FieldsHead({ icon, kicker, title, tools }: { icon?: ReactNode; kicker?: ReactNode; title: string; tools?: ReactNode }) {
  return (
    <header className="fields-head">
      <div className="fields-title">
        {icon}
        <div>
          {kicker && <span className="step-kicker">{kicker}</span>}
          <h2>{title}</h2>
        </div>
        <StepArrows />
      </div>
      {tools && <div className="fields-tools">{tools}</div>}
    </header>
  );
}

/**
 * On focus, a field that still holds one of the example texts selects it, so typing replaces it
 * (and is never appended to it).
 */
export const selectExample = (...texts: string[]) => (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
  const el = e.target;
  // selected at once, so that a key that comes right away replaces it; again after the click that
  // focused it (its mouseup would place the caret), but only while the example is still there
  if (!texts.includes(el.value.trim())) return;
  el.select();
  requestAnimationFrame(() => { if (document.activeElement === el && texts.includes(el.value.trim())) el.select(); });
};

/** What is edited: a process and a standard call some of their fields otherwise ("Owning team", "Issued by"). */
const KindOf = createContext<"process" | "standard" | undefined>(undefined);

/**
 * Brings the keyboard to the field a problem is about (after the checker's list closed and the
 * fields of its place are shown), and marks it in the problem colour; `mark` keeps the element so
 * the mark can go once the problem is fixed.
 */
function focusIssueField(issue: Issue, kind: "process" | "standard", mark: (el: HTMLElement | null) => void) {
  const { selectors, label } = issueField(fieldPath(issue), kind);
  const find = (): HTMLElement | null => {
    const box = document.querySelector<HTMLElement>(".edit-fields");
    if (!box) return null;
    for (const sel of selectors) { const el = box.querySelector<HTMLElement>(sel); if (el && el.getClientRects().length) return el; }
    // by the label the field has
    const want = label.toLowerCase();
    for (const f of box.querySelectorAll<HTMLElement>(".field")) {
      const text = (f.querySelector(".field-label")?.firstChild?.textContent ?? "").trim().toLowerCase();
      if (text && (text === want || text.endsWith(want) || want.endsWith(text))) {
        const el = f.querySelector<HTMLElement>("input, textarea, select, button");
        if (el) return el;
      }
    }
    return null;
  };
  // after the list has closed and given the keyboard back to its button
  focusWhenShown(find, mark);
}

/** How long a field a tip went to is shown (`.visited-field` in edit.css lasts as long). */
export const VISITED_SHOWN = 2400;

/**
 * Shows the field a tip went to: its field (label and all) in a soft tone for a moment, and the
 * element with the keyboard ringed as long as it has it, also after a click, when the browser
 * would show no ring.
 */
export function showVisited(el: HTMLElement) {
  const field = el.closest<HTMLElement>(".field, .req-rows, .rows-block, fieldset") ?? el;
  // the item's head stays whole above the field (which step or requirement it is), when both fit
  const column = el.closest<HTMLElement>(".edit-fields"), head = column?.querySelector<HTMLElement>(".fields-head");
  if (column && head) {
    const c = column.getBoundingClientRect(), h = head.getBoundingClientRect(), f = field.getBoundingClientRect();
    if (h.top < c.top + 12 && f.bottom - h.top <= c.height - 20) column.scrollTop -= c.top - h.top + 12;
  }
  field.classList.remove("visited-field");
  void field.offsetWidth; // start the animation again when the same field is visited twice
  field.classList.add("visited-field");
  el.classList.add("visited-focus");
  const done = () => { el.classList.remove("visited-focus"); el.removeEventListener("blur", done); };
  el.addEventListener("blur", done);
  setTimeout(() => field.classList.remove("visited-field"), VISITED_SHOWN);
}

/**
 * Where the editing screen shows the field a problem is about, for `useFieldMarks`: the field
 * `issueField` names, else the field whose label is the field's name.
 */
function editingField(kind: "process" | "standard") {
  return (issue: Issue, box: HTMLElement): HTMLElement | null => {
    const { selectors, label } = issueField(fieldPath(issue), kind);
    let el: HTMLElement | null = null;
    for (const sel of selectors) { el = box.querySelector<HTMLElement>(sel); if (el) break; }
    if (!el && label) {
      const want = label.toLowerCase();
      for (const f of box.querySelectorAll<HTMLElement>(".field")) {
        const text = (f.querySelector(".field-label")?.firstChild?.textContent ?? "").trim().toLowerCase();
        if (text && text === want) { el = f.querySelector<HTMLElement>("input, textarea, select"); break; }
      }
    }
    return el;
  };
}

/**
 * After Enter on the outline: the keyboard goes to the first field of what was chosen - a step's
 * name, else the first field, else the first button (a section with nothing in it yet: its "Add").
 * Waits for the fields to be shown (a panel that slides in on a small screen).
 */
export function focusFirstField() {
  // never a control of the head (Move this requirement): its arrow keys would move the item
  const order = [".edit-fields-body input.step-title", ".edit-fields-body .req-fields .step-core :is(input, textarea):not([disabled])",
    ".edit-fields-body :is(input, textarea, select):not([disabled]):not(.move-select)", ".edit-fields-body .empty-hint button, .edit-fields-body button:not([disabled])"];
  let tries = 30;
  const attempt = () => {
    for (const sel of order) {
      const el = document.querySelector<HTMLElement>(sel);
      if (el && el.getClientRects().length) { el.focus(); return; }
    }
    if (tries-- > 0) requestAnimationFrame(attempt);
  };
  setTimeout(attempt, 30);
}

/** The checker's findings about what is selected, at the top of its fields. */
export function ItemIssues({ issues }: { issues: Issue[] }) {
  const kind = useContext(KindOf);
  if (!issues.length) return null;
  const errors = issues.filter((i) => i.level === "error");
  const n = (list: Issue[], one: string, many: string) => `${list.length} ${list.length === 1 ? one : many}`;
  // nothing stops saving a draft: what is to fix stops publishing only
  const publishing = errors.filter((i) => !isExampleIssue(i));
  const examples = errors.filter((i) => isExampleIssue(i));
  const groups: { title: string; tone: "bad" | "warn" | "hint"; list: Issue[] }[] = [
    { list: publishing, tone: "bad", title: n(publishing, "to fix before publishing", "to fix before publishing") },
    // example texts of something new: calmer, they are simply still to be written
    { list: examples, tone: "warn", title: n(examples, "to fix before publishing: example text", "to fix before publishing: example texts") },
    { list: issues.filter((i) => i.level !== "error"), tone: "hint", title: issues.filter((i) => i.level !== "error").length === 1 ? "Suggestion" : "Suggestions" },
  ];
  return (
    <>
      {groups.filter((g) => g.list.length).map((g) => (
        <Alert key={g.title} tone={g.tone === "bad" ? "problem" : g.tone === "warn" ? "warning" : "info"} className={`item-issues ${g.tone}`} role="status" title={g.title}>
          <ul>{g.list.map((i, k) => <li key={k} className={i.level}>{issueText(i, kind)}</li>)}</ul>
        </Alert>
      ))}
    </>
  );
}

/**
 * Open feedback about a step or a requirement: shown where it is changed, because it is why people
 * edit - as one line with the first remark, so it does not push the fields away; opened on demand.
 */
export function ItemFeedback({ feedback, target, noun }: { feedback: Feedback[]; target: FeedbackTarget; noun: string }) {
  const [open, setOpen] = useState(false);
  if (!feedback.length) return null;
  return (
    <section className={`item-feedback ${open ? "open" : ""}`} aria-label={`Open feedback about this ${noun}`}>
      <button className="item-feedback-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Flag size={14} aria-hidden="true" />
        <span className="item-feedback-text"><b>{feedback.length} open feedback</b>{!open && <> · “{feedback[0].text}”</>}</span>
        <ChevronDown size={15} className="fold-chev" aria-hidden="true" />
      </button>
      {open && <ul className="fb-list">{feedback.map((f) => <FeedbackItem key={f.id} item={f} target={target} hideItem />)}</ul>}
    </section>
  );
}

// ---------- the outline

/** "2 to fix", "3 suggestions": what an outline mark stands for (the same words as on the bar). */
const markWords = (c: IssueCount, lead = "") => {
  if (c.errors) return `${lead}${c.errors} to fix`;
  if (c.warnings) return `${lead}${c.warnings} suggestion${c.warnings === 1 ? "" : "s"}`;
  return "";
};

export interface OutlineAdd {
  /** The section whose items the line at its end adds to. */
  section: string;
  /** The label of the line, e.g. "Add a step", and what the field says while empty. */
  label: string; placeholder: string;
  /** Adds an item with the name typed. */
  run: (name: string) => void;
}

/** The icon of each section, shown when the outline is a narrow rail. */
const SECTION_ICON: Record<string, LucideIcon> = {
  about: Info, before: ListChecks, people: Users, steps: Workflow, links: Link2, standards: ShieldCheck,
  scope: Crosshair, requirements: ListChecks, background: BookOpen,
};

/** The outline is a narrow rail; `open` widens it (e.g. to type the name of a new step). */
const Rail = createContext<{ rail: boolean; open: () => void }>({ rail: false, open: () => {} });

export function Outline({ entries, selected, onSelect, issues, feedback, onAdd, onMove, onNudge, moveBlocked, label, onEnter }: {
  entries: OutlineEntry[];
  /** The key of what is selected: "about", "steps/<id>". */
  selected: string;
  onSelect: (e: OutlineEntry) => void;
  /** Problems per key (see issuesByPlace). */
  issues: Map<string, IssueCount>;
  /** Open feedback per item id. */
  feedback: (item: string) => number;
  onAdd: OutlineAdd;
  /** Puts an item before another one, or (null) at the end. */
  onMove: (item: string, before: string | null) => void;
  /** Moves an item one place up or down (Alt+Up / Alt+Down). */
  onNudge: (item: string, dir: -1 | 1) => void;
  /** Why an item cannot be moved, if it cannot. */
  moveBlocked?: (item: string) => string;
  label: string;
  /** Enter on an item: after selecting it, the focus goes to its fields. */
  onEnter?: () => void;
}) {
  const items = entries.filter((e) => e.depth === 1);
  const ids = items.map((e) => e.item!);
  // on a touch screen there is no Alt key to speak of
  const touch = useMedia(TOUCH);
  const list = useRef<HTMLUListElement>(null);
  // dragging by the handle: which item, and the gap it would land in (0 = before the first)
  const [drag, setDrag] = useState<{ item: string; gap: number } | null>(null);
  const gapAt = (y: number) => {
    const rows = [...(list.current?.querySelectorAll<HTMLElement>(".outline-row.depth-1") ?? [])];
    const i = rows.findIndex((r) => { const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; });
    return i < 0 ? rows.length : i;
  };
  const startDrag = (e: React.PointerEvent, item: string) => {
    if (e.button !== 0 || moveBlocked?.(item)) return;
    e.preventDefault();
    const handle = e.currentTarget as HTMLElement;
    try { handle.setPointerCapture(e.pointerId); } catch { /* gone */ }
    const start = e.clientY;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientY - start) < 4) return;
      moved = true;
      setDrag({ item, gap: gapAt(ev.clientY) });
    };
    const up = (ev: PointerEvent) => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", cancel);
      setDrag(null);
      if (!moved) return;
      const before = dropBefore(ids, item, gapAt(ev.clientY));
      if (before !== undefined) onMove(item, before);
    };
    const cancel = () => { handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", up); handle.removeEventListener("pointercancel", cancel); setDrag(null); };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", cancel);
  };
  // The outline is one stop for Tab: the arrow keys go from item to item, Enter opens the fields
  // of the item, Alt + arrows move it.
  const roam = (e: React.KeyboardEvent, entry: OutlineEntry) => {
    const all = [...(list.current?.querySelectorAll<HTMLElement>(".outline-item") ?? [])];
    const at = all.indexOf(e.currentTarget as HTMLElement);
    const go = (i: number) => { e.preventDefault(); all[Math.max(0, Math.min(all.length - 1, i))]?.focus(); };
    if (e.altKey) return;
    if (e.key === "ArrowDown") return go(at + 1);
    if (e.key === "ArrowUp") return go(at - 1);
    if (e.key === "Home") return go(0);
    if (e.key === "End") return go(all.length - 1);
    if (e.key === "Enter") {
      e.preventDefault();
      onSelect(entry);
      onEnter?.();
    }
  };
  const keyMove = (e: React.KeyboardEvent, item: string, always = false) => {
    if (!(e.key === "ArrowUp" || e.key === "ArrowDown") || (!always && !e.altKey)) return;
    e.preventDefault();
    const why = moveBlocked?.(item);
    if (why) { notify.info(why); return; }
    onNudge(item, e.key === "ArrowUp" ? -1 : 1);
  };
  // the selected item keeps the focus where it was after a move by the keys: the row is rendered anew
  const dropping = drag ? dropBefore(ids, drag.item, drag.gap) : undefined;
  return (
    <nav className={`outline ${drag ? "dragging" : ""}`} aria-label={label}>
      <ul ref={list}>
        {entries.flatMap((e, k) => {
          // the line that adds an item comes right after the last item of its section
          const endsSection = e.section === onAdd.section && entries[k + 1]?.section !== onAdd.section;
          const c = issues.get(e.key);
          const on = selected === e.key;
          const flags = e.item ? feedback(e.item) : 0;
          const at = e.item ? ids.indexOf(e.item) : -1;
          const blocked = e.item ? moveBlocked?.(e.item) : "";
          const lane = e.lane !== undefined ? LANE_COLORS[e.lane % LANE_COLORS.length] : undefined;
          const marker = drag && e.item && dropping !== undefined && ((dropping === e.item) ? "before" : (dropping === null && at === ids.length - 1) ? "after" : "");
          const mark = c && (c.errors || c.warnings) ? markWords(c) : "";
          return [
            <li key={e.key} className={`outline-row depth-${e.depth} ${on ? "on" : ""} ${e.level ? `lvl-${e.level}` : ""} ${drag && e.item && drag.item === e.item ? "lifted" : ""} ${marker ? `drop-${marker}` : ""}`}
              style={lane ? ({ "--lane": lane } as React.CSSProperties) : undefined}>
              {e.depth === 1 && items.length > 1 && (
                <button className="outline-grip" tabIndex={-1} aria-label={`Move “${e.label}”: drag, or press the up and down arrow keys`}
                  title={blocked || "Drag to move. With the keyboard: Alt+Up or Alt+Down on the item."} aria-disabled={blocked ? true : undefined}
                  onPointerDown={(ev) => startDrag(ev, e.item!)} onKeyDown={(ev) => keyMove(ev, e.item!, true)}
                  onClick={() => { if (blocked) notify.info(blocked); }}>
                  <GripVertical size={14} />
                </button>
              )}
              <button className={`outline-item ${(e.number?.length ?? 0) > 3 ? "long-n" : ""}`} aria-current={on ? "true" : undefined} onClick={() => onSelect(e)}
                tabIndex={on || (!entries.some((x) => x.key === selected) && k === 0) ? 0 : -1}
                onKeyDown={(ev) => { if (e.item) keyMove(ev, e.item); if (!ev.defaultPrevented) roam(ev, e); }}
                title={e.who ? `${e.number}. ${e.label} - ${e.who}${e.type ? `, ${STEP_META[e.type].label}` : ""}` : e.depth === 1 ? `${e.number ? `${e.number} ` : ""}${e.label}` : e.label}
                aria-label={`${e.number && e.depth === 1 ? `${e.number} ` : ""}${e.label}${e.who ? `, by ${e.who}` : ""}${mark ? `, ${mark}` : ""}${flags ? `, ${flags} open feedback` : ""}${e.type ? `, ${STEP_META[e.type].label}` : ""}`}>
                {e.depth === 0 && SECTION_ICON[e.section] && <SectionIcon icon={SECTION_ICON[e.section]} />}
                {e.depth === 1 && (e.type ? <span className="outline-kind" aria-hidden="true"><TypeIcon type={e.type} size={20} /></span> : <span className="outline-n">{e.number}</span>)}
                {/* on the rail: the step number, or the position of the requirement */}
                {e.depth === 1 && <span className="outline-short" aria-hidden="true">{e.type ? e.number : at + 1}</span>}
                <span className="outline-label">
                  {e.depth === 1 && e.type && <span className="outline-num">{e.number}</span>}
                  {e.label}
                </span>
                {e.depth === 0 && e.count !== undefined && <span className={`outline-count ${e.count === 0 ? "none" : ""}`}>{e.count === 0 ? "none" : e.count}</span>}
                {flags > 0 && <span className="outline-flag" title={`${flags} open feedback`}><Flag size={11} strokeWidth={2.5} />{flags}</span>}
                {mark ? <span className={`outline-mark ${c!.errors > c!.examples ? "bad" : c!.errors ? "warn" : "hint"}`} title={mark}>{c!.errors || c!.warnings}</span> : null}
              </button>
            </li>,
            // its own row with a key of its own, so that it keeps the focus while items are added above it
            endsSection ? <li key={`add:${onAdd.section}`} className="outline-row outline-add-row"><OutlineAddLine add={onAdd} /></li> : null,
          ];
        })}
      </ul>
      {items.length > 1 && !touch && <p className="outline-tip">Drag <GripVertical size={12} aria-hidden="true" /> to move, or Alt + ↑ ↓</p>}
      {items.length > 1 && !touch && <p className="outline-tip">Alt + Page Up / Down: the one before or after</p>}
    </nav>
  );
}

/** "Add a step" at the end of the outline: type a name, Enter, type the next one. */
const SectionIcon = ({ icon: Icon }: { icon: LucideIcon }) => <span className="outline-sec-icon" aria-hidden="true"><Icon size={17} /></span>;

function OutlineAddLine({ add }: { add: OutlineAdd }) {
  const rail = useContext(Rail);
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const back = useRef(false);
  useEffect(() => {
    if (open) field.current?.focus();
    else if (back.current) { back.current = false; button.current?.focus(); }
  }, [open]);
  const commit = () => {
    const name = value.trim();
    if (name.length < 2) return;
    add.run(name);
    setValue("");
    // stay in the field for the next one
    requestAnimationFrame(() => field.current?.focus());
  };
  // on the rail there is no room to type: it opens the outline first
  if (!open) return <button ref={button} className="outline-add-line" title={rail.rail ? add.label : undefined} onClick={() => { if (rail.rail) rail.open(); setOpen(true); }}><Plus size={15} /><span className="outline-add-text">{add.label}</span></button>;
  return (
    <form className="outline-add-form" onSubmit={(e) => { e.preventDefault(); commit(); }}>
      <input ref={field} value={value} maxLength={80} aria-label={add.label} placeholder={add.placeholder} onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setValue(""); back.current = true; setOpen(false); } }}
        onBlur={() => { if (!value.trim()) setOpen(false); }} />
      <span className="outline-add-help">Enter adds it · Esc closes</span>
    </form>
  );
}

// ---------- the editing bar

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  run: () => void;
  danger?: boolean;
  /** Why it cannot be used right now: shown with it, and the item is disabled. */
  blocked?: string;
  /** A line under the label. */
  hint?: string;
  /** Starts a new group. */
  divider?: boolean;
}

function MoreMenu({ items }: { items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  return (
    <div className="more-menu" ref={box}>
      <button ref={button} className="eb-btn" aria-label="More" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} title="More: versions, retire, delete, AI, JSON">
        <MoreHorizontal size={17} /><span className="eb-label">More</span>
      </button>
      {open && <MenuPop items={items} onClose={() => { setOpen(false); button.current?.focus(); }} onRun={(it) => { setOpen(false); it.run(); }} />}
    </div>
  );
}

function MenuPop({ items, onClose, onRun }: { items: MenuItem[]; onClose: () => void; onRun: (it: MenuItem) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayer(ref, onClose, { focus: false });
  useEffect(() => { ref.current?.querySelector<HTMLElement>("[role=menuitem]:not([aria-disabled=true])")?.focus(); }, []);
  const move = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const all = [...(ref.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const at = all.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : (at + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length;
    all[next]?.focus();
  };
  return (
    <div ref={ref} className="menu-pop" role="menu" aria-label="More" onKeyDown={move}>
      {items.map((it) => (
        <div key={it.label} className={it.divider ? "menu-divider" : undefined}>
          <button role="menuitem" className={`menu-item ${it.danger ? "danger" : ""}`} aria-disabled={it.blocked ? true : undefined}
            onClick={() => { if (!it.blocked) onRun(it); }}>
            {it.icon}<span><b>{it.label}</b>{(it.blocked || it.hint) && <em>{it.blocked ?? it.hint}</em>}</span>
          </button>
        </div>
      ))}
    </div>
  );
}

/**
 * The checker's summary on the bar: "3 to fix", "2 suggestions", "Nothing to fix". It opens the
 * list of what it found, each entry going to its place. When Save draft or Publish… cannot be done,
 * the same list opens by itself with the reason at its top: an overlay, so nothing on the screen
 * moves.
 */
function Checker({ issues, place, onPick, reason, onReason, kind, fixBefore }: {
  issues: Issue[]; place: (i: Issue) => string; onPick: (i: Issue) => void; kind: "process" | "standard"; fixBefore?: (i: Issue) => "saving" | "publishing";
  /** Why Save draft or Publish… did not happen. */
  reason?: Notice | null; onReason: () => void;
}) {
  const [open, setOpen] = useState(false);
  const sum = checkerSummary(issues);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (reason) setOpen(true); }, [reason]);
  const close = () => { setOpen(false); onReason(); };
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node) && !(e.target as Element).closest?.(".eb-save, .eb-publish")) close(); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="checker" ref={box}>
      <button className={`eb-status ${sum.level}`} aria-expanded={open} aria-haspopup="dialog" aria-controls={open ? "edit-checker" : undefined}
        aria-disabled={!issues.length && !reason ? true : undefined} onClick={() => { if (!issues.length && !reason) return; if (open) close(); else setOpen(true); }}
        title={issues.length ? "Show what is to fix" : undefined}>
        {sum.level === "bad" ? <CircleAlert size={15} /> : sum.level === "warn" ? <TriangleAlert size={15} /> : sum.level === "hint" ? <Lightbulb size={15} /> : <CircleCheck size={15} />}{sum.text}
      </button>
      {open && <CheckerPop issues={issues} place={place} reason={reason} kind={kind} fixBefore={fixBefore} onClose={close} onPick={(i) => { close(); onPick(i); }} />}
    </div>
  );
}

function CheckerPop({ issues, place, reason, onClose, onPick, kind, fixBefore }: {
  issues: Issue[]; place: (i: Issue) => string; reason?: Notice | null; onClose: () => void; onPick: (i: Issue) => void;
  kind: "process" | "standard"; fixBefore?: (i: Issue) => "saving" | "publishing";
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayer(ref, onClose, { watch: reason });
  const fix = issues.filter((i) => i.level === "error"), hints = issues.filter((i) => i.level !== "error");
  const entry = (i: Issue, k: number) => (
    <li key={k}>
      <button className={i.level} onClick={() => onPick(i)}>
        {i.level === "error" ? (isExampleIssue(i) ? <TriangleAlert size={15} /> : <CircleAlert size={15} />) : <Lightbulb size={15} />}
        <span><b>{place(i)}</b>{issueText(i, kind)}</span>
        <ChevronRight size={14} />
      </button>
    </li>
  );
  return (
    <div ref={ref} id="edit-checker" className="checker-pop" role="dialog" aria-label="What is to fix" tabIndex={-1}>
      {reason && <Alert tone={reason.tone === "warn" ? "warning" : "problem"} className={`checker-reason ${reason.tone}`} role="alert">{reason.text}</Alert>}
      {fix.length > 0 && <>
        {/* a draft is always saved: what is to fix stops publishing (only bringing back a document
            somebody deleted needs it fixed first) */}
        <h3 className="checker-head">To fix<span>{fixBefore && fix.some((i) => fixBefore(i) === "saving") ? "stops bringing it back" : "stops publishing"}</span></h3>
        <ul>{fix.map(entry)}</ul>
      </>}
      {hints.length > 0 && <>
        <h3 className="checker-head">Suggestions<span>worth a look, never in the way</span></h3>
        <ul>{hints.map(entry)}</ul>
      </>}
      {!issues.length && !reason && <p className="muted small">Nothing to fix.</p>}
    </div>
  );
}

/**
 * A button of the editing bar. `blocked`: off (nothing to do). `unavailable`: looks unavailable
 * but can be pressed and focused - pressing it says why (the reason is also shown under the bar).
 */
export interface BarAction { label: string; run: () => void; blocked?: string; unavailable?: string; busy?: boolean }

/** The field a tip of the skill workbench sent the person to: its group opens, its optional field shows (`visitedKey`). */
export const Visiting = createContext<string | null>(null);

/** The switch between what readers will see and the skill workbench, for the page to place in the head of what readers will see. */
const ViewSwitch = createContext<ReactNode>(null);
/** Where the switch stands in the head of what readers will see: beside it, so it takes no line of its own. */
export function ViewSwitchSlot({ fallback }: { fallback?: ReactNode }) {
  const here = useContext(ViewSwitch);
  // false: the switch stands elsewhere (on a phone, in the strip above); null: there is none, the label stays
  return <>{here === false ? null : here ?? fallback}</>;
}

/** The skill workbench beside the fields: what the switch above the third column says, and what it shows. */
export interface Workbench {
  /** "The skill · 3 tips". */
  label: string;
  /** The workbench; `goTo` goes to a field the way the checker's list does, without marking it as a problem. */
  render: (goTo: (path: string) => void) => ReactNode;
  /** Open on the workbench rather than on what readers will see ("Improve this skill" on the Skills tab). */
  first?: boolean;
  /** "process/<id>": which view was open is kept for the document while it is being edited (also across a publication). */
  doc: string;
}

/** The view of the third column last chosen per document, while its editing screen is open (never in the address). */
const OPEN_VIEW = new Map<string, "readers" | "skill">();

/** How long the editing bar's state must stay the same before it is said (a passing state is not). */
export const STATE_SETTLES_MS = 900;

export function EditFrame({ kind, title, state, issues, place, onPickIssue, undo, onBack, discard, save, publish, more, unsaved, saveLine, banners, outline, middle, fields, fieldsLabel, selection, panel, setPanel, json, notice, onNotice, fieldIssues, fixBefore, stepper, workbench }: {
  kind: "process" | "standard"; title: string; state: EditState;
  issues: Issue[]; place: (i: Issue) => string; onPickIssue: (i: Issue) => void;
  undo: { canUndo: boolean; canRedo: boolean; undo: () => void; redo: () => void; undoTitle?: string; redoTitle?: string };
  onBack: () => void;
  /** "Discard changes" (to the last save) or "Discard draft" (the working draft), when there is one to discard. */
  discard?: BarAction;
  save: BarAction;
  publish: BarAction;
  more: MenuItem[];
  /** Whether there are changes on this screen that are not saved yet. */
  unsaved: boolean;
  /** The second line of the state, always true: "Not saved yet", "Draft saved 14:02", "Saved". */
  saveLine?: string;
  banners?: ReactNode;
  outline: ReactNode; middle: ReactNode; fields: ReactNode;
  /** What the fields panel shows, e.g. "Step 3: Approve the budget". */
  fieldsLabel: string;
  /** What is selected ("about", "steps/<id>"): the fields start at their top when it changes. */
  selection?: string;
  /** Which panel slides over on a small screen. */
  panel: Panel; setPanel: (p: Panel) => void;
  /** The JSON of the whole document is shown: it takes the whole width. */
  json?: boolean;
  notice?: Notice | null; onNotice: () => void;
  /** Whether a problem stops saving: only when a document somebody deleted is brought back. */
  fixBefore?: (i: Issue) => "saving" | "publishing";
  /** The problems of what the fields panel shows: each marks its own field. */
  fieldIssues?: Issue[];
  /** The item before and after the selected one, for the arrows in the head of the fields and Alt + Page Up / Down. */
  stepper?: Stepper;
  /** The skill workbench: a second view of the third column. */
  workbench?: Workbench;
}) {
  const off = (unavailable: boolean) => (unavailable ? { "aria-disabled": true, className: "eb-icon off" } : { className: "eb-icon" });
  const noun = kindNoun(kind);
  const saveWhy = useId(), publishWhy = useId(), discardWhy = useId();
  const saveOff = unavailable(save.blocked || (save.busy && "Saving…"), saveWhy);
  // while something runs, the other buttons say what is happening, never a word for another action
  const running = save?.busy ? "Saving the draft, a moment." : "Busy with the last action, a moment.";
  const publishOff = unavailable(publish.blocked || (publish.busy && running), publishWhy);
  const discardOff = unavailable(discard?.blocked || ((discard?.busy || save?.busy) && running), discardWhy);
  // the bar's state is said when its words change, never again for the same words (src/lib/announce.ts)
  const stateWords = `${state.pill}. ${state.sentence}.`;
  const saidState = useRef(stateWords);
  // only the state the bar settles on: a state passed through on the way (the moment between a publish
  // and the reload of what readers see, "Unpublished changes") is never said; nothing while saving or publishing
  const settling = !!(save?.busy || publish.busy);
  useEffect(() => {
    if (settling || saidState.current === stateWords) return;
    const t = setTimeout(() => { if (saidState.current !== stateWords) { saidState.current = stateWords; announce(stateWords); } }, STATE_SETTLES_MS);
    return () => clearTimeout(t);
  }, [stateWords, settling]);
  // on a phone the bar has two rows: Undo, Redo and Discard move into More
  const phone = useNarrow();
  // the outline as a narrow rail, to give the map the width: only when the person chose it (remembered per person)
  const email = useMe().user?.email;
  const [rail, setRail] = useState(() => {
    let stored: string | null = null;
    try { stored = localStorage.getItem(outlineKey(email)); } catch { /* not available */ }
    return outlineCollapsed(stored);
  });
  const chooseRail = (next: boolean) => {
    setRail(next);
    try { localStorage.setItem(outlineKey(email), next ? "rail" : "open"); } catch { /* not remembered */ }
  };
  // a laptop (1100-1279 px): the outline is always the narrow rail; its button opens the whole
  // outline over the fields for a moment (choosing in it closes it again)
  const laptop = useMedia(LAPTOP);
  const railShown = laptop ? panel !== "outline" : rail;
  const widen = () => (laptop ? setPanel("outline") : chooseRail(false));
  const items: MenuItem[] = phone
    ? [
        { label: "Undo", icon: <Undo2 size={16} />, run: undo.undo, blocked: undo.canUndo ? undefined : "Nothing to undo." },
        { label: "Redo", icon: <Redo2 size={16} />, run: undo.redo, blocked: undo.canRedo ? undefined : "Nothing to redo." },
        ...(discard ? [{ label: discard.label, icon: <Undo2 size={16} />, run: discard.run, blocked: discard.blocked, divider: true }] : []),
        ...more.map((m, i) => (i === 0 ? { ...m, divider: true } : m)),
      ]
    : more;
  // a new selection shows its fields from the top
  const fieldsBox = useRef<HTMLElement>(null);
  useEffect(() => { fieldsBox.current?.scrollTo({ top: 0 }); }, [selection]);
  // stepping to the item before or after: the keyboard stays in the same field (see src/lib/stepping.ts)
  const pending = useRef<{ to: string; key: string | null; outline: boolean } | null>(null);
  const step = (dir: -1 | 1) => {
    const way = dir < 0 ? stepper?.prev : stepper?.next;
    if (!way?.go || !way.to) return;
    const a = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const inFields = !!a?.closest(".edit-fields");
    // pressed again before the keyboard was back in its field: the field of the first press counts
    const before = pending.current;
    pending.current = inFields && a ? { to: way.to, key: fieldKey(factsOf(a)), outline: false }
      : before ? { ...before, to: way.to } : { to: way.to, key: null, outline: !!a?.closest(".edit-outline") };
    // leaving the field first does what leaving it always does (a new step takes its address from its name)
    if (inFields) a?.blur();
    // at once (not a frame later): a second press right after goes on from the item now selected
    way.go();
    // said, since the keyboard stays in a field of the same name: "Requirement: SEC-LOG-03 Log security events"
    announce(way.label.replace(/^(Next|Previous) (\w)/, (_, __, c: string) => c.toUpperCase()));
  };
  // the shortcut works wherever the keyboard is on the screen, also while it is between two items
  const latestStep = useRef(step);
  latestStep.current = step;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dir = stepKey(e);
      if (!dir || e.defaultPrevented || document.querySelector("[role=dialog][aria-modal=true]")) return;
      e.preventDefault();
      latestStep.current(dir);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    const p = pending.current;
    if (!p || selection !== p.to) return;
    pending.current = null;
    if (p.outline) { focusSelectedInOutline(); return; }
    if (p.key === null) return;
    requestAnimationFrame(() => { const box = document.querySelector(".edit-fields-body"); if (box) focusSameField(box, p.key); });
  }, [selection]);
  // where the fields column is: the editing screen's messages and the checker's list open over it
  useColumnPlace(fieldsBox, !!json);
  // the field the checker's list led to stays outlined until its problem is gone
  useFieldMarks(fieldIssues, {
    box: () => document.querySelector<HTMLElement>(".edit-fields"),
    find: editingField(kind), text: (i) => issueText(i, kind), example: isExampleIssue,
  });
  const [marked, setMarked] = useState<{ el: HTMLElement; issue: Issue } | null>(null);
  useEffect(() => {
    if (!marked) return;
    const still = issues.some((i) => i.path === marked.issue.path && i.message === marked.issue.message);
    if (still && marked.el.isConnected) { marked.el.classList.add("needs-fix"); marked.el.setAttribute("aria-invalid", "true"); return; }
    marked.el.classList.remove("needs-fix"); marked.el.removeAttribute("aria-invalid");
    setMarked(null);
  }, [issues, marked]);
  // the third column: what readers will see, or the skill workbench (the screen's own state, not in the address)
  const [view, setViewHere] = useState<"readers" | "skill">(() => (workbench?.first ? "skill" : workbench ? OPEN_VIEW.get(workbench.doc) ?? "readers" : "readers"));
  const wbDoc = workbench?.doc;
  const setView = (v: "readers" | "skill") => {
    setViewHere(v);
    if (wbDoc) OPEN_VIEW.set(wbDoc, v);
    // on a phone the fields lie over the column: the view tapped is the one shown
    setPanel(null);
  };
  // the choice lasts while the document is being edited (a publication renews the screen); leaving forgets it
  useEffect(() => () => {
    if (!wbDoc) return;
    const [k, id] = wbDoc.split("/");
    if (!location.hash.startsWith(`#/${k === "process" ? "p" : "s"}/${id}/edit`)) OPEN_VIEW.delete(wbDoc);
  }, [wbDoc]);
  const showSkill = !!workbench && !json && view === "skill";
  const [visiting, setVisiting] = useState<string | null>(null);
  // a tip goes to its field as the checker's list does: the item is chosen and the field takes the
  // keyboard; it is not marked as a problem
  const tipFrom = useRef<HTMLElement | null>(null);
  const goTo = (path: string) => {
    // the tip that was pressed takes the keyboard back after "Back to the skill"
    if (document.activeElement instanceof HTMLElement && document.activeElement.closest(".workbench")) tipFrom.current = document.activeElement;
    setVisiting(path);
    onPickIssue({ level: "warning", path, message: "" });
    if (phone) setPanel("fields");
    // the field is shown for a moment in the brand's soft tone (neither a problem nor a warning),
    // with the focus ring also after a click: the keyboard is there, and the eye finds it
    focusIssueField({ level: "warning", path, message: "" }, kind, (el) => { if (el) showVisited(el); });
  };
  // on a phone the words are shorter, so that the switch fits beside the name
  const viewSwitch = workbench && !json ? (
    <div className="seg middle-view" role="group" aria-label="Show beside the fields">
      <button type="button" data-focus-key="view-readers" className={`seg-item ${!showSkill ? "on" : ""}`} aria-pressed={!showSkill} aria-label="What readers will see" onClick={() => setView("readers")}>
        <span className="mv-long">What readers will see</span><span className="mv-short" aria-hidden="true">Readers</span></button>
      <button type="button" data-focus-key="view-skill" className={`seg-item ${showSkill ? "on" : ""}`} aria-pressed={showSkill} aria-label={workbench.label} onClick={() => setView("skill")}>
        <span className="mv-long">{workbench.label}</span><span className="mv-short" aria-hidden="true">{workbench.label.replace(/^The skill/, "Skill")}</span></button>
    </div>
  ) : null;
  const pickIssue = (i: Issue) => {
    onPickIssue(i);
    if (phone) setPanel("fields");
    focusIssueField(i, kind, (el) => {
      if (marked && marked.el !== el) { marked.el.classList.remove("needs-fix"); marked.el.removeAttribute("aria-invalid"); }
      if (el) setMarked({ el, issue: i });
    });
  };
  // the frame never scrolls (edit.css: `overflow: clip`); should anything ever move it, it is put
  // back at once, so the editing bar stays at the top and only the columns scroll
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const back = () => { if (el.scrollTop || el.scrollLeft) { el.scrollTop = 0; el.scrollLeft = 0; } };
    el.addEventListener("scroll", back, { passive: true });
    return () => el.removeEventListener("scroll", back);
  }, []);
  return (
    <>
    {/* printed, the editing screen is one line: paper is made from the reader's page */}
    <p className="print-only-block edit-print-note">This is the editing screen of the {noun}, a draft not yet published. Open the reader's page to print.</p>
    <div ref={frame} className={`edit-screen panel-${panel ?? "none"} ${json ? "json" : ""} ${railShown ? "outline-rail" : ""}`}>
      <header className={`edit-bar state-${state.key}`}>
        <button className="eb-btn eb-back" aria-label="Back to reading" onClick={onBack} title={`Back to reading this ${noun}`}><ArrowLeft size={16} /><span className="eb-label eb-long">Back to reading</span><span className="eb-label eb-short" aria-hidden="true">Back</span></button>
        <div className="eb-title">
          <span className="eb-kicker">Editing {noun}</span>
          <h1 title={title}>{title || "(no name yet)"}</h1>
        </div>
        {/* the state as one named group (read when it is reached); a change is said by the announcer */}
        <div className="eb-state" role="group" aria-label={`${state.pill}. ${state.sentence}.${saveLine ? ` ${saveLine}.` : ""}`}>
          <span className="eb-state-top">
            <span className={`state-pill ${state.key}`}>{state.pill}</span>
            {saveLine && <span className={`eb-saved ${unsaved ? "unsaved" : ""}`}>{saveLine}</span>}
          </span>
          <span className="eb-sentence" title={state.sentence}>{state.sentence}</span>
        </div>
        <span className="spacer" />
        <div className="eb-tools">
          {!phone && <>
            <button {...off(!undo.canUndo)} onClick={() => undo.canUndo && undo.undo()} aria-label="Undo" title={undo.undoTitle ?? "Undo the last change (Ctrl+Z)"}><Undo2 size={17} /></button>
            <button {...off(!undo.canRedo)} onClick={() => undo.canRedo && undo.redo()} aria-label="Redo" title="Redo (Ctrl+Shift+Z)"><Redo2 size={17} /></button>
          </>}
          <Checker issues={issues} place={place} onPick={pickIssue} reason={notice} onReason={onNotice} kind={kind} fixBefore={fixBefore} />
        </div>
        <div className="eb-actions">
          <MoreMenu items={items} />
          {/* unavailable, they stay reachable with the keyboard, their reason their description (ui.tsx: unavailable) */}
          {discard && !phone && <button className="eb-btn eb-discard" {...discardOff.props} onClick={discardOff.guard(discard.run)}>{discard.label}</button>}
          <button className="eb-btn eb-save" {...saveOff.props} onClick={saveOff.guard(save.run)} title={save.blocked ? undefined : "Save the changes as a draft (Ctrl+S)"}>
            {unsaved && !save.busy && <span className="eb-dot" aria-hidden="true" />}{save.busy ? "Saving…" : save.label}
          </button>
          <button className={`eb-btn eb-publish ${publish.unavailable ? "unavailable" : ""}`} {...publishOff.props} onClick={publishOff.guard(publish.run)}
            aria-description={!publish.blocked && publish.unavailable ? publish.unavailable : undefined}><Send size={15} />{publish.label}</button>
          <UnavailableWhy id={discardWhy} reason={discard?.blocked || ((discard?.busy || save?.busy) && running)} />
          <UnavailableWhy id={saveWhy} reason={save.blocked || (save.busy && "Saving…")} />
          <UnavailableWhy id={publishWhy} reason={publish.blocked || (publish.busy && running)} />
        </div>
      </header>
      {banners && <div className="edit-banners">{banners}</div>}
      <div className="panel-strip">
        <button className="btn small outline-toggle-strip" onClick={() => setPanel(panel === "outline" ? null : "outline")} aria-expanded={panel === "outline"} title="Outline"><ListTree size={15} /><span className="strip-word">Outline</span></button>
        <button className="btn small fields-toggle" onClick={() => setPanel(panel === "fields" ? null : "fields")} aria-expanded={panel === "fields"}><PanelRight size={15} /><span>{fieldsLabel}</span></button>
        {/* on a phone the switch of the third column stands here, where it takes no height from the map */}
        {phone && viewSwitch}
      </div>
      <div className="edit-body">
        <aside id="edit-outline" className="edit-outline" aria-label="Outline">
          <div className="panel-close"><b>Outline</b><button className="icon-btn" onClick={() => setPanel(null)} aria-label="Close the outline"><X size={18} /></button></div>
          <div className="outline-head">
            <button className="icon-btn outline-toggle" onClick={() => (railShown ? widen() : laptop ? setPanel(null) : chooseRail(true))} aria-expanded={!railShown} aria-controls="edit-outline"
              aria-label={railShown ? "Show the outline with names" : "Narrow the outline"} title={railShown ? "Show the outline with names" : "Narrow the outline to give the map more room"}>
              {railShown ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
            </button>
          </div>
          <Rail.Provider value={{ rail: railShown, open: widen }}>{outline}</Rail.Provider>
        </aside>
        <aside ref={fieldsBox} className={`edit-fields ${selection?.includes("/") ? "on-item" : ""}`} aria-label={`Fields: ${fieldsLabel}`} onKeyDown={(e) => {
          // Escape in the fields goes back to the selected item in the outline
          if (e.key !== "Escape" || e.defaultPrevented || (e.target as Element).closest?.("[role=dialog], .kind-pop, .quick-add")) return;
          const item = document.querySelector<HTMLElement>(".outline [aria-current=true]");
          if (!item) return;
          e.preventDefault();
          if (phone) setPanel("outline");
          requestAnimationFrame(() => item.focus());
        }}>
          <div className="panel-close"><button className="btn small ghost" onClick={() => { setPanel(null); if (showSkill) focusSoon(() => tipFrom.current?.isConnected ? tipFrom.current : document.querySelector<HTMLElement>(".workbench .workbench-tip")); }}><ArrowLeft size={16} />{showSkill ? "Back to the skill" : kind === "process" ? "Back to the map" : "Back to the requirements"}</button></div>
          <KindOf.Provider value={kind}><Stepping.Provider value={{ stepper, step }}><Visiting.Provider value={visiting}>{fields}</Visiting.Provider></Stepping.Provider></KindOf.Provider>
        </aside>
        {/* after the fields: what they change, as readers will see it ("Skip to the page" leads here) */}
        <main className={`edit-middle ${showSkill ? "on-skill" : ""}`} aria-label={showSkill ? "The skill" : "What readers will see"}>
          {showSkill ? <>{!phone && viewSwitch}{workbench.render(goTo)}</> : <ViewSwitch.Provider value={phone && viewSwitch ? false : viewSwitch}>{middle}</ViewSwitch.Provider>}
        </main>
        {panel && <div className="panel-scrim" onClick={() => setPanel(null)} aria-hidden="true" />}
      </div>
    </div>
    </>
  );
}

export type Panel = "outline" | "fields" | null;

/** A laptop: the outline is the narrow rail, and opens over the fields on demand. */
const LAPTOP = "(min-width: 1100px) and (max-width: 1279px)";

/**
 * Tells the page where the fields column is (`--edit-fields-left`, `--edit-fields-width`) and
 * where the editing bar ends (`--edit-bar-bottom`): the editing screen's messages and the
 * checker's list are placed over the fields with them (edit.css). Gone when the screen is left,
 * or while the fields are not shown (the JSON view), so messages elsewhere keep their place. A
 * message that comes over the field being typed in scrolls the fields so that it stays in view.
 */
function useColumnPlace(fieldsBox: React.RefObject<HTMLElement | null>, off: boolean) {
  useEffect(() => {
    const root = document.documentElement;
    const names = ["--edit-fields-left", "--edit-fields-width", "--edit-bar-bottom", "--edit-messages"];
    const clear = () => names.forEach((n) => root.style.removeProperty(n));
    const box = fieldsBox.current;
    if (off || !box || typeof ResizeObserver === "undefined") { clear(); return; }
    const place = () => {
      const r = box.getBoundingClientRect();
      if (!r.width) { clear(); return; }
      root.style.setProperty("--edit-fields-left", `${Math.round(r.left)}px`);
      root.style.setProperty("--edit-fields-width", `${Math.round(r.width)}px`);
      root.style.setProperty("--edit-bar-bottom", `${Math.round(document.querySelector(".edit-bar")?.getBoundingClientRect().bottom ?? 0)}px`);
    };
    // a new message: the field being typed in stays above it
    const messages = () => {
      const toasts = document.querySelector<HTMLElement>(".toasts");
      const t = toasts?.getBoundingClientRect();
      root.style.setProperty("--edit-messages", `${Math.ceil(t?.height ?? 0)}px`);
      const a = document.activeElement;
      if (!t || !t.height || !(a instanceof HTMLElement) || !box.contains(a)) return;
      const over = a.getBoundingClientRect().bottom + 12 - t.top;
      if (over > 0) box.scrollBy({ top: over });
    };
    place();
    const ro = new ResizeObserver(place);
    for (const el of [box, document.querySelector(".edit-outline"), document.querySelector(".edit-bar"), document.querySelector(".edit-body")]) if (el) ro.observe(el);
    const toasts = document.querySelector(".toasts");
    const watch = new ResizeObserver(messages);
    if (toasts) watch.observe(toasts);
    window.addEventListener("resize", place);
    return () => { ro.disconnect(); watch.disconnect(); window.removeEventListener("resize", place); clear(); };
  }, [fieldsBox, off]);
}

/** Whether the screen is as narrow as a phone (the stylesheet's breakpoint for the editing screen). */
function useNarrow() {
  const query = "(max-width: 760px)";
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const m = window.matchMedia?.(query);
    if (!m) return;
    const on = () => setNarrow(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return narrow;
}

/**
 * "Publish…": what changed since the published version, a note for the list of versions, and
 * what publishing means for readers. Blocked, with the reason, while the checker has errors.
 */
export function PublishDialog({ noun, first, changes, version, blocked, onPublish, onClose, since, lastSavedBy, lastSavedAt, skill }: {
  noun: string;
  /** Somebody else saved what is published last: their name (and when). */
  lastSavedBy?: string; lastSavedAt?: string;
  /** Never published before: says who will be able to see it. */
  first: boolean;
  /** What readers will see differently, a line each (see publishList); some marked as undoing a newer change. */
  changes: PublishLine[]; version?: number; blocked?: string;
  /** What publishing does to the skill (`publishSkillLine`); left out, nothing is said about it. */
  skill?: string;
  /** Who published since these changes were started (for the marked lines). */
  since?: string;
  onPublish: (note: string) => Promise<boolean>; onClose: () => void;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const words = publishDialogWords(noun, first, version, lastSavedBy, lastSavedAt);
  const go = async () => {
    if (blocked || busy) return;
    setBusy(true);
    try { if (await onPublish(note)) onClose(); } finally { setBusy(false); }
  };
  return (
    <Modal title={words.title}
      subtitle={words.audience ? `${words.subtitle}Until now only ${draftAudience(noun === "standard" ? "standard" : "process")} could see it.` : words.subtitle}
      onClose={onClose}
      footer={<><span className="spacer" /><button className="btn" onClick={onClose}>Not yet</button>
        {/* never native disabled: while it works and after a failure the keyboard stays on it */}
        <button className="btn primary" {...unavailable(blocked || (busy && "Publishing, a moment."), "publish-why").props} onClick={go}><Send size={15} />{busy ? "Publishing…" : "Publish"}</button>
        <UnavailableWhy id="publish-why" reason={blocked || (busy && "Publishing, a moment.")} /></>}>
      <div className="publish-body">
        {first
          ? <p>Everybody who signs in to the portal will be able to find and read it. {skill ?? "Its skill is made, and search and AI agents find it."}</p>
          : <>
              <h3 className="mini-title">What readers will see differently</h3>
              {changes.length
                ? <ul className="publish-changes">{changes.map((c, i) => (
                    <li key={i} className={c.undoes ? "undoes" : undefined}>
                      {c.text}
                      {c.undoes && <span className="publish-undoes"><TriangleAlert size={13} aria-hidden="true" />This would undo a change {since ?? "somebody else"} published since you started</span>}
                    </li>
                  ))}</ul>
                : <p className="muted">Nothing that readers see is different.</p>}
            </>}
        <label className="field">
          <span className="field-label">Note for the list of versions{" "}<em aria-hidden="true">Optional. Tells others what changed and why.</em></span>
          <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder={first ? "e.g. First version" : "e.g. Added the security review"} data-autofocus=""
            onKeyDown={(e) => { if (e.key === "Enter") go(); }} />
        </label>
        {blocked
          ? <Alert tone="problem" role="alert">{blocked}</Alert>
          : <>
              <p className="publish-sentence"><Send size={14} />Readers see it as soon as you publish.</p>
              {skill && !first && <p className="publish-sentence publish-skill"><Sparkles size={14} />{skill}</p>}
            </>}
      </div>
    </Modal>
  );
}
