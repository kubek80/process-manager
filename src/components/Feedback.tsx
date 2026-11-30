import { useEffect, useId, useRef, useState } from "react";
import { Check, CircleCheck, Flag, History, RotateCcw, ThumbsUp, Trash2 } from "lucide-react";
import type { Feedback, FeedbackKind, Process, Standard, TargetKind } from "../types";
import { useChangeBlocked, useFeedbackActions } from "../lib/session";
import { confirmDialog, unavailable, UnavailableWhy } from "./ui";
import { announce } from "../lib/announce";
import { focusSoon } from "../lib/focus";
import { formatDate } from "../lib/dates";

export const FEEDBACK_KINDS: Record<FeedbackKind, { label: string; hint: string }> = {
  broken: { label: "Doesn’t work", hint: "I followed it and it failed" },
  outdated: { label: "Out of date", hint: "It has changed since this was written" },
  unclear: { label: "Unclear", hint: "I don’t understand what to do" },
  idea: { label: "Suggestion", hint: "It could be easier" },
};

export const openCount = (list: Feedback[] = [], itemId?: string) =>
  list.filter((f) => !f.resolved && (itemId === undefined || f.itemId === itemId)).length;

/** What feedback can be about: a process with its steps, or a standard with its requirements. */
export interface FeedbackTarget {
  kind: TargetKind;
  id: string;
  whole: string; // "The whole process"
  part: string; // "step" / "requirement"
  items: { id: string; label: string }[];
}
export const processTarget = (p: Process): FeedbackTarget => ({
  kind: "process", id: p.id, whole: "The whole pattern", part: "step",
  items: p.steps.map((s, i) => ({ id: s.id, label: `Step ${i + 1}: ${s.title}` })),
});
export const standardTarget = (s: Standard): FeedbackTarget => ({
  kind: "standard", id: s.id, whole: "The whole standard", part: "requirement",
  items: s.requirements.map((r) => ({ id: r.id, label: `${r.id}: ${r.title}` })),
});

/** Three clicks: what kind, a sentence, send. Who you are comes from your sign-in. */
export function FeedbackForm({ target, itemId, pickItem, onDone, autoFocus }: {
  target: FeedbackTarget; itemId?: string; pickItem?: boolean; onDone?: () => void;
  /** Puts the cursor in the text field when the form appears. */
  autoFocus?: boolean;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const blocked = useChangeBlocked(); // viewing as somebody else: what is typed stays, Send is unavailable
  useEffect(() => { if (autoFocus) field.current?.focus(); }, [autoFocus]);
  const actions = useFeedbackActions();
  // the first kind fits what it is about: a pattern is followed and can fail; a rule is more often unclear
  const [kind, setKind] = useState<FeedbackKind>(target.kind === "standard" ? "unclear" : "broken");
  const [text, setText] = useState("");
  const [picked, setPicked] = useState(itemId ?? "");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const sendWhy = useId();
  const sendOff = unavailable(blocked || (busy ? "Sending…" : text.trim().length < 3 && "Write at least three characters first."), sendWhy);
  const send = async () => {
    if (text.trim().length < 3 || busy) return;
    setBusy(true);
    const ok = await actions.add({ targetKind: target.kind, targetId: target.id, itemId: (pickItem ? picked : itemId) || undefined, kind, text: text.trim() });
    setBusy(false);
    if (!ok) return;
    const words = text.trim();
    setText(""); setSent(true); setTimeout(() => setSent(false), 2500);
    announce("Thanks - the owner has been told.");
    onDone?.();
    // the keyboard on the new entry where it is listed, else back in the field
    focusSoon(() => {
      const li = [...document.querySelectorAll<HTMLElement>(".fb-list > li")].find((x) => x.textContent?.includes(words.slice(0, 40)));
      if (li) { li.tabIndex = -1; return li; }
      return field.current;
    });
  };

  return (
    <div className="fb-form">
      <div className="seg fb-kinds" role="group" aria-label="Kind of feedback">
        {(Object.keys(FEEDBACK_KINDS) as FeedbackKind[]).map((k) => (
          <button key={k} type="button" className={`seg-item ${kind === k ? "on" : ""}`} aria-pressed={kind === k} title={FEEDBACK_KINDS[k].hint} onClick={() => setKind(k)}>{FEEDBACK_KINDS[k].label}</button>
        ))}
      </div>
      {pickItem && (
        <select value={picked} onChange={(e) => setPicked(e.target.value)} aria-label="Which part">
          <option value="">{target.whole}</option>
          {target.items.map((it) => <option key={it.id} value={it.id}>{it.label}</option>)}
        </select>
      )}
      <textarea ref={field} rows={3} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} aria-label="Your feedback"
        placeholder={target.kind === "process" ? "What happened? e.g. “The catalogue item is now called ‘Cloud project (GCP)’.”" : "What is wrong or unclear? e.g. “Does this also apply to one-off migration scripts?”"}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send(); }} />
      <div className="fb-send">
        <button className="btn primary" {...sendOff.props} onClick={sendOff.guard(send)}><Flag size={15} aria-hidden="true" />Send feedback</button>
        <UnavailableWhy id={sendWhy} reason={blocked || (busy ? "Sending…" : text.trim().length < 3 && "Write at least three characters first.")} />
        {sent && <p className="fb-thanks"><CircleCheck size={15} aria-hidden="true" />Thanks - the owner has been told.</p>}
      </div>
    </div>
  );
}

export function FeedbackItem({ item, target, onSelect, hideItem }: {
  item: Feedback; target: FeedbackTarget; onSelect?: (id: string) => void; hideItem?: boolean;
}) {
  const actions = useFeedbackActions();
  const blocked = useChangeBlocked();
  const part = item.itemId ? target.items.find((it) => it.id === item.itemId) : undefined;
  const remove = async () => {
    const yes = await confirmDialog({
      title: "Delete this feedback?",
      body: <>“{item.text.length > 140 ? `${item.text.slice(0, 140)}…` : item.text}” {item.mine ? "is" : `from ${item.author.name} is`} removed for everyone. This cannot be undone.</>,
      confirmLabel: "Delete feedback", danger: true,
    });
    if (yes) actions.remove(item);
  };
  return (
    <li className={`fb-item ${item.kind} ${item.resolved ? "resolved" : ""}`} tabIndex={-1}>
      <div className="fb-meta">
        <span className={`fb-kind ${item.kind}`}>{FEEDBACK_KINDS[item.kind]?.label ?? item.kind}</span>
        {!hideItem && item.itemId && (part
          ? <button className="fb-step" onClick={() => onSelect?.(item.itemId!)}>{part.label}</button>
          : <span className="muted">a {target.part} that was removed</span>)}
        {!hideItem && !item.itemId && <span className="muted">{target.whole.replace("The whole", "Whole")}</span>}
        <span className="spacer" />
        <span className="muted">{item.mine ? "You" : item.author.name} · {formatDate(item.createdAt)}</span>
      </div>
      <p>{item.text}</p>
      {item.stale && <p className="fb-stale"><History size={13} />This {target.part} was changed after the feedback was written. It may already be fixed.</p>}
      {item.resolved && <p className="fb-fixed"><Check size={13} />Marked as fixed{item.resolvedBy ? ` by ${item.resolvedBy}` : ""}{item.resolvedAt ? ` on ${formatDate(item.resolvedAt)}` : ""}</p>}
      <div className="fb-actions">
        {!item.mine && !item.resolved && (
          <button className={`btn small ${item.alsoHitByMe ? "on" : "ghost"}`} aria-pressed={item.alsoHitByMe} disabled={!!blocked} title={blocked || undefined} onClick={() => actions.alsoHit(item, !item.alsoHitByMe)}>
            <ThumbsUp size={14} />{item.alsoHitByMe ? "You hit this too" : "I hit this too"}
          </button>
        )}
        {item.alsoHit > 0 && <span className="fb-count" title="People who hit the same problem">+{item.alsoHit} also hit this</span>}
        <span className="spacer" />
        {item.canManage && (
          <button className="btn small ghost" disabled={!!blocked} title={blocked || undefined} onClick={() => actions.resolve(item, !item.resolved)}>
            {item.resolved ? <RotateCcw size={14} /> : <Check size={14} />}{item.resolved ? "Reopen" : "Mark as fixed"}
          </button>
        )}
        {(item.canManage || item.mine) && <button className="icon-btn danger" disabled={!!blocked} title={blocked || undefined} onClick={remove} aria-label={`Delete feedback: “${item.text.slice(0, 60)}${item.text.length > 60 ? "…" : ""}”`}><Trash2 size={15} /></button>}
      </div>
    </li>
  );
}

/** How many items of feedback the tab shows at a time. */
export const FEEDBACK_PAGE = 20;

export function FeedbackTab({ target, feedback, onSelect, focus, onFocused }: {
  target: FeedbackTarget; feedback: Feedback[]; onSelect: (id: string) => void;
  /** Arrived to give feedback: the form is brought into view and the cursor put in it. */
  focus?: boolean; onFocused?: () => void;
}) {
  const form = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!focus) return;
    form.current?.scrollIntoView({ block: "nearest" });
    onFocused?.();
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps
  const [shown, setShown] = useState(FEEDBACK_PAGE);
  const list = useRef<HTMLUListElement>(null);
  // open first, most reported first, then newest
  const sorted = [...feedback].sort((a, b) =>
    Number(a.resolved) - Number(b.resolved) || b.alsoHit - a.alsoHit || b.createdAt.localeCompare(a.createdAt));
  return (
    <div className="fb-tab">
      <section className="fb-new" ref={form} id="give-feedback" aria-labelledby="give-feedback-title">
        <h2 id="give-feedback-title">Give feedback</h2>
        <p className="muted">{target.kind === "process" ? "Something not working, out of date or unclear? Or an idea to make it easier?" : "Something wrong or unclear? Or an idea to make it better?"} Tell the owner in a sentence. No ticket needed.</p>
        <FeedbackForm target={target} pickItem autoFocus={focus} />
      </section>
      <section>
        <h2>{openCount(feedback)} open <span className="muted">· {feedback.length - openCount(feedback)} handled</span></h2>
        {feedback.length === 0 && <p className="muted">No feedback yet.</p>}
        <ul className="fb-list" ref={list}>
          {sorted.slice(0, shown).map((f) => <FeedbackItem key={f.id} item={f} target={target} onSelect={onSelect} />)}
        </ul>
        {/* very many: a page at a time, open first; the keyboard goes on to the first item it showed */}
        {sorted.length > shown && (
          <button type="button" className="btn small fb-more" onClick={() => {
            const from = shown;
            setShown(shown + FEEDBACK_PAGE);
            focusSoon(() => list.current?.querySelectorAll<HTMLElement>(":scope > li")[from] ?? null);
          }}>Show {Math.min(FEEDBACK_PAGE, sorted.length - shown)} more of {sorted.length - shown}</button>
        )}
      </section>
    </div>
  );
}
