import { cloneElement, Component, isValidElement, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { Alert, AlertIcon } from "./Alert";
import { ClipboardList, GitPullRequest, Stamp, Eye, Hourglass, Send, Users, Bot, FileText, ShieldCheck, Split, Workflow, ConciergeBell, SquareCheck, X, Check, Copy, CircleAlert, RotateCcw, TriangleAlert, type LucideIcon } from "lucide-react";
import type { Issue, StepType } from "../types";
import { STEP_META } from "../lib/stepMeta";
import { copyText, isLoadFailure } from "../lib/store";
import "../share.css";
import { announce, sentences } from "../lib/announce";
import { focusNear, focusSoon } from "../lib/focus";

export const STEP_ICON: Record<StepType, LucideIcon> = {
  form: ClipboardList, code: GitPullRequest, approval: Stamp, review: Eye, wait: Hourglass,
  communication: Send, meeting: Users, automation: Bot, document: FileText, verify: ShieldCheck,
  decision: Split, subprocess: Workflow, service: ConciergeBell, task: SquareCheck,
};

export function TypeIcon({ type, size = 36 }: { type: StepType; size?: number }) {
  const Icon = STEP_ICON[type] ?? SquareCheck;
  return (
    <span className="type-icon" style={{ "--c": STEP_META[type]?.color ?? "var(--step-plain)", "--c-bg": STEP_META[type]?.tile ?? "var(--step-plain-bg)", width: size, height: size } as React.CSSProperties}>
      <Icon size={Math.round(size * 0.52)} strokeWidth={2} />
    </span>
  );
}

/** Does the reader ask for less movement? Used for scrolling; the stylesheet handles animations. */
export const prefersReducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
export const scrollBehavior = (): ScrollBehavior => (prefersReducedMotion() ? "auto" : "smooth");

/**
 * Scrolls a part of the page to the top and makes sure it is there when the scroll has come to
 * rest: on a long page, what is passed on the way can change its height (charts that are drawn
 * as they come into view), so a smooth scroll can end beside its target. The correction is
 * made at once, at most twice, and never after the person has scrolled themselves.
 */
export function scrollToStart(el: HTMLElement) {
  el.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
  let last = window.scrollY, still = 0, corrections = 0, ticks = 0, stopped = false;
  const stop = () => { stopped = true; };
  const mine = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
  mine.forEach((e) => window.addEventListener(e, stop, { passive: true, once: true }));
  const timer = window.setInterval(() => {
    const y = window.scrollY;
    still = y === last ? still + 1 : 0;
    last = y;
    if (!stopped && still >= 2) {
      // where the start lands: under the bars that stay on screen (the page's scroll padding) plus the element's own margin
      const want = (parseFloat(getComputedStyle(el).scrollMarginTop) || 0) + (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0);
      const off = Math.abs(el.getBoundingClientRect().top - want) > 8;
      const atEnd = y + window.innerHeight >= document.documentElement.scrollHeight - 2;
      if (off && !atEnd && corrections < 2) { corrections++; still = 0; el.scrollIntoView({ behavior: "auto", block: "start" }); return; }
      stopped = true;
    }
    if (stopped || ++ticks > 60) {
      window.clearInterval(timer);
      mine.forEach((e) => window.removeEventListener(e, stop));
    }
  }, 100);
}

/** Which edges of a strip that scrolls sideways have more behind them: "start", "end", both, or none. */
export function cutEdges(scrollLeft: number, scrollWidth: number, clientWidth: number): string {
  if (scrollWidth - clientWidth < 2) return "";
  const at = Math.abs(scrollLeft); // right-to-left pages count from 0 downwards
  return [at > 1 ? "start" : "", at < scrollWidth - clientWidth - 1 ? "end" : ""].filter(Boolean).join(" ");
}

/**
 * A strip that scrolls sideways (tabs, a row of sections on a phone) says that there is more:
 * `data-fade` names its cut edges ("start", "end") on the strip's frame (its parent, `.fade-frame`),
 * which draws the fade over the strip's edges. Never a mask on the strip itself: a mask would cut
 * away the focus ring of whatever inside it has the keyboard.
 */
export function useScrollFade(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const frame = el.parentElement?.classList.contains("fade-frame") ? el.parentElement : el;
    const set = () => {
      const edges = cutEdges(el.scrollLeft, el.scrollWidth, el.clientWidth);
      if (edges) frame.setAttribute("data-fade", edges); else frame.removeAttribute("data-fade");
    };
    set();
    el.addEventListener("scroll", set, { passive: true });
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(set);
    watch?.observe(el);
    return () => { el.removeEventListener("scroll", set); watch?.disconnect(); };
  }, [ref]);
}

// ---------- layers: dialogs, side panels and pop-ups

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const focusables = (node: HTMLElement) => [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
const focusInto = (node: HTMLElement) => (node.querySelector<HTMLElement>("[data-autofocus]") ?? node).focus({ preventScroll: true });

/** Open layers, oldest first. Escape only ever closes the one on top. */
const layers: object[] = [];

/**
 * Keyboard and focus behaviour shared by everything that opens on top of the page:
 * focus moves in when it opens and back to what opened it when it closes, Escape closes
 * the topmost layer only, and a `modal` layer keeps Tab inside.
 *
 * - `focus: false` leaves the focus where it is (a pop-up under its own button).
 * - `watch`: when this value changes while the layer stays open (a side panel showing another
 *   item), focus moves in again unless it is already inside.
 * - `returnFocus`: where to put the focus when the opener is gone by the time the layer closes.
 */
export function useLayer(ref: RefObject<HTMLElement | null>, onClose: () => void, opts: {
  modal?: boolean; focus?: boolean; watch?: unknown; returnFocus?: () => HTMLElement | null;
} = {}) {
  const { modal = false, focus = true, watch } = opts;
  const latest = useRef({ onClose, returnFocus: opts.returnFocus });
  latest.current = { onClose, returnFocus: opts.returnFocus };
  // noted while rendering: by the time effects run an autoFocus field inside may already have the focus
  const opener = useRef<HTMLElement | null | undefined>(undefined);
  if (opener.current === undefined) opener.current = typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null;

  useEffect(() => {
    const node = ref.current;
    const token = {};
    layers.push(token);
    if (focus && node && !node.contains(document.activeElement)) focusInto(node);
    const onKey = (e: KeyboardEvent) => {
      if (layers[layers.length - 1] !== token) return;
      if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); latest.current.onClose(); return; }
      if (e.key !== "Tab" || !modal || !node) return;
      const items = focusables(node);
      const first = items[0], last = items[items.length - 1];
      const active = document.activeElement;
      if (!first) { e.preventDefault(); node.focus(); }
      else if (!node.contains(active)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && (active === first || active === node)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      layers.splice(layers.indexOf(token), 1);
      // only when the focus was inside (and is now nowhere): never steal it from where the person went
      const active = document.activeElement;
      if (active && active !== document.body && !(node && node.contains(active))) return;
      const back = opener.current?.isConnected ? opener.current : latest.current.returnFocus?.();
      // what opened it is gone (a menu item): the place it was in ("More")
      if (back) back.focus({ preventScroll: true }); else if (opener.current) focusNear(opener.current);
    };
  }, [ref, modal, focus]);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const node = ref.current, active = document.activeElement;
    if (!focus || !node || node.contains(active)) return;
    if (active instanceof HTMLElement && active !== document.body) opener.current = active;
    focusInto(node);
  }, [watch]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function Modal({ title, subtitle, onClose, children, wide, footer, closable = true, className }: {
  title: ReactNode; subtitle?: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode;
  /** A class of its own for the dialog box, for a page that sizes it (Admin › Code map's enlarged chart). */
  className?: string;
  /** false: a question that has to be answered with one of its buttons - no X to close it. */
  closable?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useLayer(ref, onClose, { modal: true });
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={`modal ${wide ? "wide" : ""} ${className ?? ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <header className="modal-head">
          <div>
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p className="muted">{subtitle}</p>}
          </div>
          {closable && <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>}
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}

// ---------- questions and notices, instead of the browser's own pop-ups

export interface ConfirmOptions {
  title: string; body?: ReactNode; confirmLabel?: string; cancelLabel?: string; danger?: boolean;
  /** The keyboard starts on the cancel answer (as for `danger`), e.g. "Look at them first". */
  startOnCancel?: boolean;
}
/** A question with a third answer: `preferred` is the main button, the confirm button the other way on. */
export interface ChoiceOptions extends ConfirmOptions { preferredLabel: string }
export type Choice = "preferred" | "confirm" | "cancel";
export interface NoticeAction { label: string; run: () => void }
/**
 * `key` names the action a message is about ("publish", "lists"): a newer message of the same action
 * replaces the older ones, so a failure is gone once the next try succeeds or fails again. Without
 * one, a failure's own title is its key.
 */
interface Notice { id: number; kind: "error" | "info" | "note"; title: string; detail?: string; action?: NoticeAction; key?: string }
interface Question extends ConfirmOptions { preferredLabel?: string; answer: (choice: Choice) => void }

let ui: { question: Question | null; notices: Notice[] } = { question: null, notices: [] };
const listeners = new Set<() => void>();
const setUi = (next: Partial<typeof ui>) => { ui = { ...ui, ...next }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
let nextId = 1;
const MAX_NOTICES = 4;

/** Asks a yes/no question in the app's own dialog. Resolves to true when the person confirms. */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return ask(options).then((c) => c === "confirm");
}

/**
 * Asks with three answers: the main button (`preferredLabel`, e.g. "Save draft and leave"), the
 * confirm button (`confirmLabel`, e.g. "Leave without saving", in the problem colour with
 * `danger`) and the cancel button. Closing the dialog is "cancel".
 */
export function chooseDialog(options: ChoiceOptions): Promise<Choice> {
  return ask(options);
}

function ask(options: ConfirmOptions & { preferredLabel?: string }): Promise<Choice> {
  return new Promise((resolve) => {
    ui.question?.answer("cancel"); // a newer question replaces an unanswered one
    setUi({ question: { ...options, answer: (choice) => { setUi({ question: null }); resolve(choice); } } });
  });
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : typeof e === "string" ? e : e == null ? undefined : String(e));
const dismiss = (id: number) => setUi({ notices: ui.notices.filter((n) => n.id !== id) });
function push(n: Omit<Notice, "id">): number {
  const key = n.key ?? (n.kind === "error" ? n.title : undefined);
  const id = nextId++;
  // a newer message of the same action replaces the older ones; a confirmation replaces the
  // confirmation before it, so an old "done" never stands beside a newer one
  const kept = ui.notices.filter((x) => {
    const xKey = x.key ?? (x.kind === "error" ? x.title : undefined);
    if (key && xKey === key) return false;
    return !(n.kind === "info" && !n.action && x.kind === "info" && !x.action);
  });
  setUi({ notices: [...kept, { ...n, id }].slice(-MAX_NOTICES) });
  // heard through the one lasting live region (the message itself is not a status born with its
  // words), every time: a person who tries again and fails again hears it again
  announce(sentences(n.title, n.detail, n.action && `${n.action.label} is in the message`), n.kind === "error" ? "assertive" : "polite");
  // what went wrong stays until it is closed; the rest goes away by itself
  if (n.kind !== "error") setTimeout(() => dismiss(id), n.action ? 8000 : 4500);
  return id;
}

/** Small messages in the corner of the screen. `detail` may be the error that was caught. */
export const notify = {
  error: (title: string, detail?: unknown, action?: NoticeAction, key?: string) => push({ kind: "error", title, detail: messageOf(detail), action, key }),
  info: (text: string, action?: NoticeAction, detail?: string, key?: string) => push({ kind: "info", title: text, action, detail, key }),
  /** Information, not a success: what was asked for is not there, a filter was left out (the information tone, no tick). */
  note: (text: string, detail?: string) => push({ kind: "note", title: text, detail }),
  dismiss,
};

function ConfirmDialog({ q }: { q: Question }) {
  return (
    <Modal title={q.title} onClose={() => q.answer("cancel")}
      footer={q.preferredLabel ? <>
        <button className={`btn ${q.danger ? "danger" : ""}`} onClick={() => q.answer("confirm")}>{q.confirmLabel ?? "OK"}</button>
        <span className="spacer" />
        <button className="btn" onClick={() => q.answer("cancel")}>{q.cancelLabel ?? "Cancel"}</button>
        <button className="btn primary" data-autofocus="" onClick={() => q.answer("preferred")}>{q.preferredLabel}</button>
      </> : <>
        <span className="spacer" />
        <button className="btn" data-autofocus={q.danger || q.startOnCancel ? "" : undefined} onClick={() => q.answer("cancel")}>{q.cancelLabel ?? "Cancel"}</button>
        <button className={`btn primary ${q.danger ? "danger" : ""}`} data-autofocus={q.danger || q.startOnCancel ? undefined : ""} onClick={() => q.answer("confirm")}>{q.confirmLabel ?? "OK"}</button>
      </>}>
      <div className="confirm-body">{q.body ?? "Are you sure?"}</div>
    </Modal>
  );
}

/** Mounted once, at the top of the app: shows the open question and the notices. */
/**
 * A bar stuck to the bottom of the window (unsaved changes, with Save and Discard): while it is
 * there, the messages bottom right are lifted above it, so that they never cover its buttons.
 */
export function useBottomBar(ref: RefObject<HTMLElement | null>, active: boolean) {
  useEffect(() => {
    const el = ref.current;
    const root = document.documentElement;
    if (!active || !el) return;
    const set = () => root.style.setProperty("--bottom-bar", `${Math.ceil(el.getBoundingClientRect().height) + 12}px`);
    set();
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(set);
    watch?.observe(el);
    return () => { watch?.disconnect(); root.style.removeProperty("--bottom-bar"); };
  }, [ref, active]);
}

export function Notices() {
  const state = useSyncExternalStore(subscribe, () => ui);
  return (
    <>
      {state.question && <ConfirmDialog q={state.question} />}
      <div className="toasts" aria-label="Messages">
        {state.notices.map((n) => (
          <div key={n.id} className={`toast ${n.kind}`}>
            <span className={`alert-icon toast-icon alert-${n.kind === "error" ? "problem" : n.kind === "note" ? "info" : "success"}`} aria-hidden="true"><AlertIcon tone={n.kind === "error" ? "problem" : n.kind === "note" ? "info" : "success"} /></span>
            <p><strong>{n.title}</strong>{n.detail && <span>{n.detail}</span>}</p>
            {n.action && <button className="btn small" onClick={() => { n.action!.run(); dismiss(n.id); }}>{n.action.label}</button>}
            <button className="icon-btn" onClick={() => dismiss(n.id)} aria-label="Close this message"><X size={15} /></button>
          </div>
        ))}
      </div>
    </>
  );
}

// ---------- loading, failed loading and crashes

export function Loading({ page, label = "Loading…" }: { page?: boolean; label?: string }) {
  const text = <p className="muted loading" role="status">{label}</p>;
  return page ? <div className="page">{text}</div> : text;
}

/**
 * Something could not be loaded: say so, and offer to try again. Never looks like an empty list. It
 * is the problem alert (icon beside the title, Try again under it), said through the one announcer
 * when it appears (a region born with its words is often not read), and, when it is all the page
 * has (`page`), it takes the keyboard, so that the person is not left on what they pressed before.
 */
export function LoadError({ what, error, onRetry, page }: { what: string; error?: string; onRetry?: () => void; page?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    announce(sentences(what, error), "assertive");
    if (page) focusSoon(() => box.current);
  }, [what, error, page]);
  return (
    <div ref={box} className="load-error-place" tabIndex={page ? -1 : undefined}>
      <Alert tone="problem" className="load-error" title={what}
        actions={onRetry && <button className="btn small" onClick={onRetry}><RotateCcw size={14} aria-hidden="true" />Try again</button>}>
        {error}
      </Alert>
    </div>
  );
}

/** The page shown for a fault in a page: its heading takes the keyboard, and it is said. */
function Crash({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { announce(sentences(title, lead), "assertive"); focusSoon(() => head.current); }, [title, lead]);
  return (
    <div className="page crash">
      <h1 ref={head} tabIndex={-1}>{title}</h1>
      <p className="lead">{lead}</p>
      {children}
    </div>
  );
}

/** Keeps a crash in one page from blanking the whole app. `resetKey` changes when the reader goes elsewhere. */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: unknown }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error(error); }
  componentDidUpdate(prev: { resetKey?: unknown }) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }
  render() {
    if (!this.state.error) return this.props.children;
    const loading = isLoadFailure(this.state.error.message);
    return (
      <Crash title={loading ? "This page could not be loaded" : "Something went wrong on this page"}
        lead={loading ? "Could not reach the portal. Check your connection, then reload the page. Nothing you saved is lost." : "The page could not be shown. Nothing you saved is lost. Reload the page, or go back to the start and try again."}>
        <div className="btn-row">
          <button className="btn primary" onClick={() => window.location.reload()}><RotateCcw size={16} />Reload</button>
          <button className="btn" onClick={() => { window.location.hash = "#/"; this.setState({ error: null }); }}>Back to the start</button>
        </div>
        <details className="crash-detail">
          <summary>Details</summary>
          <p className="muted small">For support: {this.state.error.message}</p>
        </details>
      </Crash>
    );
  }
}

export function CopyButton({ text, label, primary, icon, name, copied }: {
  text: () => string; label: string; primary?: boolean; icon?: ReactNode;
  /** What it copies, for a screen reader ("Copy the skill"); the visible word stays `label`. */
  name?: string;
  /** What is said once it is copied ("The skill is copied."). */
  copied?: string;
}) {
  const [ok, setOk] = useState(false);
  // the browser refused: the text, selected, to copy by hand (as Share's dialog does)
  const [manual, setManual] = useState<string | null>(null);
  return (
    <>
      <button
        className={`btn ${primary ? "primary" : ""}`} aria-label={name}
        onClick={async () => {
          const t = text();
          let done = false;
          try { done = await copyText(t); } catch { done = false; }
          if (done) { setOk(true); announce(copied ?? "Copied."); setTimeout(() => setOk(false), 1600); } else setManual(t);
        }}
      >
        {ok ? <Check size={16} /> : icon ?? <Copy size={16} />}
        {ok ? "Copied" : label}
      </button>
      {manual !== null && <Modal title="Copy it yourself" onClose={() => setManual(null)}><ManualCopy text={manual} rows={12} /></Modal>}
    </>
  );
}

/** The one way to copy by hand when the browser does not allow copying: the sentence and the text, selected. */
export function ManualCopy({ text, rows = 2 }: { text: string; rows?: number }) {
  return (
    <div className="share-manual">
      <p>{MANUAL_COPY}</p>
      <textarea readOnly rows={rows} value={text} aria-label="Text to copy" autoFocus onFocus={(e) => e.currentTarget.select()} />
    </div>
  );
}
export const MANUAL_COPY = "Your browser did not allow copying. Select the text below and copy it (Ctrl+C, or ⌘C on a Mac).";

/**
 * A control that cannot be used right now stays reachable with the keyboard: `aria-disabled`, its
 * reason as its description (the element `UnavailableWhy` draws with the same id), and pressing it
 * does nothing (`guard`). Never only a `title`, and never native `disabled`, which takes it out of
 * the Tab order with its reason. The muted look is the disabled look (styles.css).
 */
export function unavailable(reason: string | false | null | undefined, id: string) {
  const off = !!reason;
  return {
    props: off ? { "aria-disabled": true as const, "aria-describedby": id } : {},
    guard: <A extends unknown[]>(run: (...a: A) => unknown) => (...a: A) => { if (!off) run(...a); },
  };
}
/**
 * The one sentence of viewing as another person (`useChangeBlocked`), written once on the page by the
 * View-as band under this id: every control that would change something points at it.
 */
export const VIEWING_WHY = "viewing-as-why";
/**
 * A control that would change something, while an admin views the portal as somebody else: in
 * the one way of `unavailable` (focusable, `aria-disabled`, the viewing-as sentence its
 * description, the one muted style), and a press does nothing (the View-as band stops it). Never
 * native `disabled` or a lone `title` for it. A form's fields: the form is described once.
 */
export const whileViewing = (blocked: string | false | null | undefined) => unavailable(blocked, VIEWING_WHY);

/** The reason a control is unavailable, its description: visible where there is room (`shown`), else for screen readers only. */
export function UnavailableWhy({ id, reason, shown }: { id: string; reason?: string | false | null; shown?: boolean }) {
  if (!reason) return null;
  return <span id={id} className={shown ? "unavailable-why" : "sr-only"}>{reason}</span>;
}

/**
 * A labelled field: its name is the label alone; the hint is its description (each said once), with a
 * space between them in the text. A problem found by a checker is added to the description by
 * `useFieldMarks`. The control is the one element inside (an input, a select, a text area or a
 * component that passes `aria-describedby` on).
 */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const id = useId();
  const child = hint && isValidElement<{ "aria-describedby"?: string }>(children)
    ? cloneElement(children, { "aria-describedby": [children.props["aria-describedby"], id].filter(Boolean).join(" ") })
    : children;
  return (
    <label className="field">
      <span className="field-label">{label}{hint && <>{" "}<em id={id} aria-hidden="true">{hint}</em></>}</span>
      {child}
    </label>
  );
}

/**
 * A checker's problems as a list, each an instruction in the words of `issueText` (`text`; never
 * a path), with where it is in front (`place`) and a secondary detail after it (`detail`, such as
 * the place in the JSON) when that helps. With `onPick` each is a button that leads to its field.
 */
export function IssueList({ issues, text, place, detail, onPick, pickTitle, label }: {
  issues: Issue[]; text: (i: Issue) => string; place?: (i: Issue) => string; detail?: (i: Issue) => string | undefined;
  onPick?: (i: Issue) => void; pickTitle?: string;
  /** What the list is called for a screen reader. */
  label?: string;
}) {
  return (
    <ul className={`issues ${onPick ? "clickable" : ""}`} aria-label={label}>
      {issues.map((i, k) => {
        const more = detail?.(i);
        const body = <>
          {i.level === "error" ? <CircleAlert size={15} aria-hidden="true" /> : <TriangleAlert size={15} aria-hidden="true" />}
          <span className="issue-words">{place && <b className="issue-place">{place(i)}</b>}{place && " "}{text(i)}{more && <code className="issue-detail">{more}</code>}</span>
        </>;
        return <li key={k} className={i.level}>{onPick ? <button type="button" title={pickTitle} onClick={() => onPick(i)}>{body}</button> : body}</li>;
      })}
    </ul>
  );
}
