import { ChangeLink } from "./ChangeLink";
import { mergeLists, type ListsMerge } from "../lib/mergeLists";
import { LIST_WORDS } from "../lib/validate";
import { Component, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Alert } from "./Alert";
import { ArrowLeft, Check, CircleAlert, GitCompare, History, Redo2, RotateCcw, Save, TriangleAlert, Undo2, Wrench } from "lucide-react";
import type { DocMeta, DocVersion, Status, TargetKind } from "../types";
import type { Draft } from "../lib/draft";
import { compare, describeChange, summarize, type Change } from "../lib/diff";
import { ApiError, loadCatalog, loadHistory, loadVersion } from "../lib/store";
import { useCatalog } from "../lib/catalog";
import { author, steppedMessage, deletedSentence, goneDraftSentence, newerChangesLine, publishLines, savedByText, savedWhen, unpublishedLine, versionByText } from "../lib/editing";
import { formatDateTime } from "../lib/dates";
import { useMedia } from "../lib/media";
import { PagePrintFoot } from "./Governance";
import { announce } from "../lib/announce";
import { cap } from "../lib/diff";
import { useMe } from "../lib/session";
import { draftAudience } from "../lib/rights";
import { isLoadFailure } from "../lib/store";
import { LoadError, Modal, notify, unavailable, UnavailableWhy, type NoticeAction } from "./ui";
import { kindNoun, kindNouns } from "../lib/kinds";

/** Shared by the pages that edit something: processes, standards and the lists. */

const when = formatDateTime;

export { savedWhen };

/** The fields of an entry of the lists, in words, for the conflict dialog. */
const FIELD_WORDS: Record<string, string> = {
  name: "name", alsoCalled: "other names", summary: "summary", description: "description", team: "team", form: "request form",
  formLabel: "words of the button", contacts: "contact details", contact: "contact details", pillar: "pillar", tribe: "tribe", domain: "domain", icon: "icon", url: "link",
};

/**
 * The editing screen's own messages - what a delete, a move, Undo or Redo did, and what failed: a
 * new one replaces the one before (an old "Undo" would undo something else by now), and they end when the screen
 * is left (`clear`, when the editing session closes).
 */
let editMessage: number | null = null;
/** The message on screen carries Undo, and the change it undoes is the newest one (`fresh`). */
let undoing: { fresh: boolean } | null = null;
/** The message on screen says that something failed. */
let failing = false;
export const editNotice = {
  info(text: string, action?: NoticeAction, detail?: string): number {
    if (editMessage !== null) notify.dismiss(editMessage);
    editMessage = notify.info(text, action, detail);
    undoing = action ? { fresh: true } : null;
    failing = false;
    return editMessage;
  },
  /** A failure that is over (the action worked after all, or a conflict says what is true now) goes. */
  clearFailure() {
    if (editMessage !== null && failing) { notify.dismiss(editMessage); editMessage = null; }
    failing = false;
  },
  /**
   * The draft changed (EditSession, after every change): a message whose Undo would now take back
   * something else than what it names goes away. The change that made the message is let pass.
   */
  draftChanged() {
    if (!undoing || editMessage === null) return;
    if (undoing.fresh) { undoing.fresh = false; return; }
    notify.dismiss(editMessage);
    editMessage = null;
    undoing = null;
  },
  /** A failure on the editing screen: one message at a time holds for failures too. */
  error(text: string, detail?: unknown, action?: NoticeAction): number {
    if (editMessage !== null) notify.dismiss(editMessage);
    undoing = null;
    editMessage = notify.error(text, detail, action, "edit");
    failing = true;
    return editMessage;
  },
  clear() {
    if (editMessage !== null) notify.dismiss(editMessage);
    editMessage = null;
    undoing = null;
  },
};

/**
 * On the reader's page: a never-published draft is marked as one, and its editors are told,
 * calmly, when there are unpublished changes (`meta.draft` is only sent to them).
 */
export function DraftLine({ meta, status, editHref, noun, publisher }: {
  meta?: DocMeta; status: Status; editHref?: string; noun: string;
  /** For somebody who may draft but not publish it: who does, e.g. "An owner of Google Cloud". */
  publisher?: string;
}) {
  const myEmail = useMe().user?.email;
  if (status === "draft") {
    return (
      <Alert tone="warning" className="draft-line never" role="note" title="Draft"
        actions={editHref && <ChangeLink className="btn small" href={editHref}>Continue editing</ChangeLink>}>
        Readers do not see this {noun} yet. Only {draftAudience(noun === "standard" ? "standard" : "process")} can open it.
        {/* changes that still have something to fix are kept on the editing screen, not shown here */}
        {meta?.draft && editHref ? ` ${newerChangesLine(meta.draft, myEmail)}` : ""}
      </Alert>
    );
  }
  if (!meta?.draft || !editHref) return null;
  return (
    <Alert tone="info" className="draft-line" role="note" actions={<ChangeLink className="btn small" href={editHref}>Continue editing</ChangeLink>}>
      {unpublishedLine(meta.draft, myEmail, publisher)}
    </Alert>
  );
}

/** A process or standard that was stored with problems and cannot be shown. */
export function NotShown({ kind, title, editHref, back, problems }: { kind: TargetKind; title: string; editHref?: string; back: () => void; problems: number }) {
  return (
    <div className="page">
      <button className="back" onClick={back}><ArrowLeft size={16} />All {kindNouns(kind)}</button>
      <h1>{title}</h1>
      <Alert tone="warning" className="banner" role="alert" title={`This ${kindNoun(kind)} cannot be shown`}
        actions={editHref && <a className="btn small" href={editHref}><Wrench size={14} />Repair it</a>}>
        What is stored has {problems || "some"} problem{problems === 1 ? "" : "s"}. {editHref ? "Repair it on the editing screen." : "Its owners have been told through the health check."}
      </Alert>
    </div>
  );
}

/** "Version 7" - opens the list of versions. For everyone, not only editors. */
export function VersionTag({ meta, onOpen }: { meta?: DocMeta; onOpen: () => void }) {
  if (!meta?.version) return null;
  return (
    <button className="version-tag" onClick={onOpen} title={`Stored ${when(meta.updatedAt)} by ${meta.updatedByName || meta.updatedBy}. Press to see all versions.`}>
      <History size={13} />Version {meta.version}
    </button>
  );
}

/**
 * Undo, redo, what changed, discard and save. Shown while there are unsaved edits; otherwise a
 * quiet "Saved". `blocked` is a reason why saving is not possible right now; `onSaved` follows a
 * save that went through (the lists say that everyone sees it now).
 */
export function SaveBar<T>({ d, editor, blocked, onSaved, toFix, onStepped }: {
  d: Draft<T>; editor: boolean; blocked?: string; onSaved?: () => void;
  /**
   * After Undo or Redo: what it did (`before` → `after`), said and shown by the page (the lists bring the
   * entry into view and name it). Without it, the bar says "Undone." / "Done again.".
   */
  onStepped?: (dir: "undo" | "redo", before: T, after: T) => void;
  /** What stops saving, as a button that goes to the list of it ("2 to fix"): the reason in view, never only a title. */
  toFix?: { count: number; onShow: () => void };
}) {
  const [note, setNote] = useState("");
  const undoButton = useRef<HTMLButtonElement>(null);
  const phone = useMedia("(max-width: 760px)"); // the note's hint shortens with the bar
  // unavailable, Save changes stays reachable and keeps the keyboard through a save (ui.tsx: unavailable)
  const saveWhy = useId();
  const saveOff = unavailable(blocked || (d.saving && "Saving…"), saveWhy);
  const save = async () => { if (await d.save(note)) { setNote(""); onSaved?.(); } };
  // Undo and Redo say what they did: the page knows how (the lists), else in general words
  const stepped = useRef<{ dir: "undo" | "redo"; before: T } | null>(null);
  const step = (dir: "undo" | "redo") => {
    stepped.current = { dir, before: d.draft };
    if (dir === "undo") d.undo(); else d.redo();
    if (!onStepped) announce(steppedMessage(dir));
  };
  useEffect(() => {
    const s = stepped.current;
    if (!s || s.before === d.draft) return;
    stepped.current = null;
    onStepped?.(s.dir, s.before, d.draft);
  }, [d.draft]); // eslint-disable-line react-hooks/exhaustive-deps
  // somebody who only reads sees nothing here - unless they did change something
  if (!editor && !d.dirty && !d.canUndo && !d.canRedo) return null;
  // Undo, Redo and the state at the end are always the same elements, so that the keyboard
  // focus stays where it is when a draft becomes saved or the other way round. A button that
  // has nothing to do is marked as unavailable instead of being removed.
  const off = (unavailable: boolean) => (unavailable ? { "aria-disabled": true, className: "icon-btn off" } : { className: "icon-btn" });
  return (
    <div className="save-bar">
      <button ref={undoButton} {...off(!d.canUndo)} onClick={() => { if (d.canUndo) step("undo"); }} aria-label="Undo" title="Undo the last change (Ctrl+Z)"><Undo2 size={17} /></button>
      <button {...off(!d.canRedo)} onClick={() => { if (d.canRedo) step("redo"); }} aria-label="Redo" title="Redo (Ctrl+Shift+Z)"><Redo2 size={17} /></button>
      {d.dirty && <>
        <input className="save-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder={phone ? "Note" : "What changed? (optional)"} aria-label="What changed? (optional)"
          title="Kept with this version, so others can see what was changed and why"
          onKeyDown={(e) => { if (e.key === "Enter" && !blocked && !d.saving) save(); }} />
        {/* Discard can be undone, so the focus moves to Undo */}
        <button className="btn save-discard" onClick={() => { d.discard(); undoButton.current?.focus(); }} aria-label="Discard" title="Go back to the saved version. Can be undone."><RotateCcw size={16} aria-hidden="true" /><span className="save-word">Discard</span></button>
        {toFix && toFix.count > 0 && <button type="button" className="btn save-to-fix" onClick={toFix.onShow}><CircleAlert size={16} aria-hidden="true" />{toFix.count} to fix</button>}
      </>}
      {d.dirty
        ? <button key="state" className={`btn primary ${toFix && toFix.count > 0 ? "save-held" : ""}`.trim()} {...saveOff.props} onClick={saveOff.guard(save)}><Save size={16} />{d.saving ? "Saving…" : <>Save<span className="save-word"> changes</span></>}</button>
        : <button key="state" className="saved" aria-disabled="true"><Check size={14} />Saved</button>}
      <UnavailableWhy id={saveWhy} reason={d.dirty && (blocked || (d.saving && "Saving…"))} />
    </div>
  );
}

/** Told when the server has a newer version than the one being edited. */
export function BehindBanner<T>({ d, meta, noun }: { d: Draft<T>; meta?: DocMeta; noun: string }) {
  if (!d.behind || !d.dirty || d.conflict) return null;
  return (
    <Alert tone="warning" className="banner" title={`${meta?.updatedByName || meta?.updatedBy || "Somebody else"} saved a newer version of ${noun}${meta?.version ? ` (version ${meta.version})` : ""}`}
      // opens the comparison without trying to save: a save could be refused for another reason first
      actions={<button className="btn small" onClick={() => d.raiseConflict({ exists: true, version: meta?.version, updatedBy: meta?.updatedBy || undefined, updatedByName: meta?.updatedByName, updatedAt: meta?.updatedAt || undefined })}>Compare and decide</button>}>
      That was while you were editing. Your changes are still here.
    </Alert>
  );
}

/** Changes between two versions, in plain words. */
export function ChangeList({ changes }: { changes: Change[] }) {
  if (!changes.length) return <p className="muted">Nothing that readers see is different.</p>;
  return (
    <ul className="change-list">
      {changes.map((c, i) => <li key={i} className={c.kind}><span className="change-kind">{c.kind}</span>{describeChange(c)}</li>)}
    </ul>
  );
}

/**
 * Somebody else saved while this person was editing. Nothing is overwritten without a
 * decision: look at what they changed, then continue from their version or keep your own.
 */
/** The warning of the conflict dialog that says why saving is not possible now. */
const BLOCKED_WHY = "conflict-blocked-why";

export function ConflictDialog<T>({ d, kind, id, noun, blocked, theirs: loadTheirs, onRestore, wasPublished, startedFrom }: {
  d: Draft<T>; kind: TargetKind | "catalog"; id: string; noun: string;
  /** Why saving is not possible right now, e.g. the checker found problems. */
  blocked?: string;
  /**
   * The edits are a working draft (unpublished changes) that somebody else saved first: loads
   * what they saved. Without it the conflict is about versions of the document.
   */
  theirs?: () => Promise<unknown>;
  /**
   * It was deleted: brings it back with what is on screen (as a draft for a process or standard,
   * checked first). Without it, "Save mine and bring it back" saves straight away.
   */
  onRestore?: () => void;
  /** It was published before it was deleted: it comes back as a draft readers do not see. */
  wasPublished?: boolean;
  /** The published version the unpublished changes were started from (to tell a publish from a discard). */
  startedFrom?: number;
}) {
  const c = d.conflict;
  const { catalog } = useCatalog();
  const myEmail = useMe().user?.email;
  const who = author(c ?? undefined, myEmail);
  const [theirs, setTheirs] = useState<Change[] | "failed" | null>(null);
  const [attempt, setAttempt] = useState(0);
  // the lists: what they saved now, merged entry by entry with mine (mergeLists)
  const [listsNow, setListsNow] = useState<{ merge: ListsMerge; theirs: unknown; version: number } | "failed" | null>(null);
  useEffect(() => {
    setListsNow(null);
    if (!c?.exists || kind !== "catalog") return;
    let live = true;
    loadCatalog().then(({ catalog: now, version }) => {
      if (live) setListsNow({ merge: mergeLists(d.saved as unknown as Record<string, unknown>, d.clean as unknown as Record<string, unknown>, now as unknown as Record<string, unknown>), theirs: now, version });
    }, () => { if (live) setListsNow("failed"); });
    return () => { live = false; };
  }, [c?.version, c?.exists, kind, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
  // their draft already holds every change of mine (they built on what I saved): theirs is the safe choice
  const [holdsMine, setHoldsMine] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setTheirs(null);
    if (!c?.exists || !c.version || kind === "catalog") return;
    let live = true;
    (loadTheirs ? loadTheirs() : loadVersion<unknown>(kind, id, c.version)).then((doc) => {
      if (!live) return;
      setTheirs(compare(kind, d.saved, doc, catalog));
      const mine = compare(kind, d.saved, d.clean, catalog), missing = compare(kind, doc, d.clean, catalog);
      const key = (x: Change) => `${x.what}|${x.id ?? ""}|${typeof x.label === "string" ? x.label : ""}`;
      setHoldsMine(mine.length === 0 || !missing.some((m) => mine.some((x) => key(x) === key(m) || (x.id && x.id === m.id))));
    }, () => { if (live) setTheirs("failed"); });
    return () => { live = false; };
  }, [c?.version, c?.exists, kind, id, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
  // who deleted it, or who published the shared draft, is in the list of versions
  // (the server names who deleted it to those who could edit it: then the versions are not needed)
  const latest = useLatestVersion(kind, id, !!c && !c.exists && !c.deletedBy);
  if (!c) return null;
  const run = (fn: () => Promise<unknown>) => async () => { setBusy(true); try { await fn(); } finally { setBusy(false); } };
  // why saving over theirs is not possible now (the rights, the JSON, viewing as somebody else): said in the dialog's warning
  const stop = unavailable(blocked, BLOCKED_WHY);

  if (!c.exists && c.draft) {
    return (
      <Modal title={wasPublished === false ? "The newer changes are gone" : "The unpublished changes are gone"}
        subtitle={goneDraftSentence(latest, startedFrom, myEmail, wasPublished !== false, c)} onClose={d.dismissConflict}
        footer={<><span className="spacer" /><button className="btn" onClick={d.dismissConflict}>Keep editing</button>
          <button className="btn primary" disabled={busy} onClick={run(() => d.keepMine())}>Save mine as a new draft</button></>}>
        <p>Your changes are still here and not saved. Saving starts a new draft with your changes. If something was published meanwhile, you are shown what changed and asked before yours is published over it.</p>
      </Modal>
    );
  }
  if (loadTheirs && c.exists) {
    return (
      <Modal title={who.you ? "You saved the draft in another window first" : "Somebody else saved the draft first"}
        subtitle={`${who.you ? "You" : who.name} saved ${wasPublished === false ? "newer changes to the draft" : "the unpublished changes"} ${c.updatedAt ? `at ${when(c.updatedAt)}` : ""}${who.you ? " in another window or tab" : ""}, after you started editing here.`} onClose={d.dismissConflict}
        footer={<>
          <button className="btn" onClick={d.dismissConflict}>Keep editing</button>
          <span className="spacer" />
          <button className={`btn ${holdsMine ? "primary" : ""}`} disabled={busy} onClick={run(d.takeTheirs)} title="Continue from their draft. Undo puts your whole version back.">Use their draft</button>
          <button className={`btn danger ${holdsMine ? "" : "primary"}`} disabled={busy && !blocked} {...stop.props} onClick={stop.guard(run(() => d.keepMine()))}
            title={blocked ? undefined : "Your version becomes the draft. Theirs is replaced."}>Save mine over theirs</button>
        </>}>
        {holdsMine
          ? <Alert tone="success" title="Their draft already holds your changes">They saved on top of what you saved. “Use their draft” loses nothing of yours; “Save mine over theirs” would take back what they added.</Alert>
          : <p>{wasPublished === false ? "There is one shared draft." : "There is one shared draft of unpublished changes."} Yours are still here and not saved. Nothing was overwritten.</p>}
        <h3 className="mini-title"><GitCompare size={14} />What their draft has that you started without</h3>
        {theirs === "failed" ? <LoadError what="Their draft could not be loaded." onRetry={() => setAttempt(attempt + 1)} />
          : theirs ? <ChangeList changes={theirs} /> : <p className="muted">Looking…</p>}
        {blocked && <Alert tone="warning" id={BLOCKED_WHY}>{blocked} Until then you can only continue from their draft.</Alert>}
        <p className="muted small">“Use their draft” continues from what they saved. Undo then puts your whole version back as it was, also where theirs is newer: nothing is merged. “Save mine over theirs” replaces their draft with yours.</p>
      </Modal>
    );
  }
  if (!c.exists) {
    return (
      <Modal title={`${cap(noun)} was deleted`} onClose={d.dismissConflict}
        subtitle={deletedSentence(c.deletedBy ? { version: 0, deleted: true, savedBy: c.deletedBy, savedByName: c.deletedByName, savedAt: c.deletedAt ?? "" } : latest, myEmail)}
        footer={<><span className="spacer" /><button className="btn" onClick={d.dismissConflict}>Keep editing</button>
          <button className="btn primary" disabled={busy} onClick={onRestore ? () => { d.dismissConflict(); onRestore(); } : run(() => d.keepMine("Restored after it was deleted"))}>Save mine and bring it back</button></>}>
        <p>Your changes are still here. Saving brings {noun} back with your version; ask whoever deleted it first if you are not sure.</p>
        {onRestore && <p>{wasPublished ? "It comes back as a draft: readers see it again when you publish." : "It comes back as a draft: readers see it when you publish."}</p>}
      </Modal>
    );
  }
  if (kind === "catalog" && listsNow && listsNow !== "failed") {
    const m = listsNow.merge;
    const said = (x: { list: string; name: string; how: string }) => `${x.name} (${LIST_WORDS[x.list as keyof typeof LIST_WORDS]?.one ?? x.list}) ${x.how}`;
    const both = m.conflicts.length === 0;
    const lost = m.theirs;
    return (
      <Modal title={who.you ? "You saved in another window first" : "Somebody else saved first"} subtitle={`${who.name} saved the lists ${c.updatedAt ? `at ${when(c.updatedAt)}` : ""}, after you started editing.`} onClose={d.dismissConflict}
        footer={<>
          <button className="btn" onClick={d.dismissConflict}>Keep editing</button>
          <span className="spacer" />
          {both && <button className="btn primary" disabled={busy && !blocked} {...stop.props} onClick={stop.guard(run(() => d.keepBoth(m.merged as unknown as T, listsNow.theirs as T, listsNow.version, "Saved with the changes of somebody else")))}>Keep both</button>}
          <button className="btn" disabled={busy} onClick={run(d.takeTheirs)} title="Continue from their version. Undo puts your whole version back.">Use their version</button>
          <button className={`btn danger ${both ? "" : "primary"}`} disabled={busy && !blocked} {...stop.props} onClick={stop.guard(run(() => d.keepMine(`Saved over version ${c.version}`)))}
            title={blocked ? undefined : "Your version becomes the newest. Theirs stays in the list of versions."}>Save mine over theirs</button>
        </>}>
        <p>Your changes are still here and not saved. Nothing was overwritten.</p>
        <h3 className="mini-title"><GitCompare size={14} />What they changed</h3>
        {m.theirs.length ? <ul className="change-list">{m.theirs.map((x) => <li key={`${x.list}/${x.id}`}>{said(x)}</li>)}</ul> : <p className="muted">Nothing that your changes touch.</p>}
        <h3 className="mini-title">What you changed</h3>
        {m.mine.length ? <ul className="change-list">{m.mine.map((x) => <li key={`${x.list}/${x.id}`}>{said(x)}</li>)}</ul> : <p className="muted">Nothing.</p>}
        {both
          ? <Alert tone="success" title="You changed different entries">“Keep both” saves your changes on top of theirs. Nothing of either is lost.</Alert>
          : <Alert tone="warning" title="You both changed the same entries">{m.conflicts.map((x) => `${x.name}${x.fields.length ? `: ${x.fields.map((f) => FIELD_WORDS[f] ?? f).join(", ")}` : ""}`).join("; ")}. Choose whose version to keep.</Alert>}
        {lost.length > 0 && <p className="muted small">“Save mine over theirs” takes back what they changed: {lost.map((x) => x.name).join(", ")}.</p>}
      </Modal>
    );
  }
  return (
    <Modal title={who.you ? "You saved in another window first" : "Somebody else saved first"} subtitle={`${who.name} saved version ${c.version} ${c.updatedAt ? `at ${when(c.updatedAt)}` : ""}, after you started editing version ${d.base}.`} onClose={d.dismissConflict}
      footer={<>
        <button className="btn" onClick={d.dismissConflict}>Keep editing</button>
        <span className="spacer" />
        <button className="btn" disabled={busy} onClick={run(d.takeTheirs)} title="Continue from their version. Undo puts your whole version back.">Use their version</button>
        <button className="btn primary danger" disabled={busy && !blocked} {...stop.props} onClick={stop.guard(run(() => d.keepMine(`Saved over version ${c.version}`)))}
          title={blocked ? undefined : "Your version becomes the newest. Theirs stays in the list of versions."}>Save mine over theirs</button>
      </>}>
      <p>Your changes are still here and not saved. Nothing was overwritten.</p>
      {kind !== "catalog" && <>
        <h3 className="mini-title"><GitCompare size={14} />What they changed</h3>
        {theirs === "failed" ? <LoadError what="What they changed could not be loaded." onRetry={() => setAttempt(attempt + 1)} />
          : theirs ? <ChangeList changes={theirs} /> : <p className="muted">Looking…</p>}
      </>}
      {kind === "catalog" && listsNow === "failed" && <LoadError what="What they changed could not be loaded." onRetry={() => setAttempt(attempt + 1)} />}
      {kind === "catalog" && listsNow === null && <p className="muted">Looking…</p>}
      {blocked && <Alert tone="warning" id={BLOCKED_WHY}>{blocked} Until then you can only continue from their version.</Alert>}
      <p className="muted small">“Use their version” continues from what they saved. Undo then puts your whole version back as it was, also where theirs is newer: nothing is merged.
        “Save mine over theirs” makes your version the newest; theirs stays in the list of versions and can be restored.</p>
    </Modal>
  );
}

/** The newest entry of the list of versions, once `enabled` (undefined while unknown or not loaded). */
function useLatestVersion(kind: TargetKind | "catalog", id: string, enabled: boolean): DocVersion | undefined {
  const [latest, setLatest] = useState<DocVersion | undefined>();
  useEffect(() => {
    setLatest(undefined);
    if (!enabled || kind === "catalog") return;
    let live = true;
    loadHistory(kind, id).then((list) => { if (live) setLatest(list[0]); }, () => { /* said without a name */ });
    return () => { live = false; };
  }, [kind, id, enabled]);
  return latest;
}

/**
 * When a part of the editing screen fails to show (a fault in the app, not in the person's work),
 * the work is not thrown away: the draft lives above this boundary. It offers Undo of the last
 * change (which usually brings the screen back), trying again, and saving the draft. It starts
 * afresh by itself whenever the draft changes.
 */
export class EditingBoundary extends Component<{
  children: ReactNode; resetKey: unknown; noun: string;
  onUndo?: () => void; onSave?: () => Promise<boolean>; onBack: () => void;
}, { error: Error | null; key: unknown; saved: "" | "saving" | "saved" | "failed" }> {
  state = { error: null as Error | null, key: this.props.resetKey, saved: "" as "" | "saving" | "saved" | "failed" };
  static getDerivedStateFromError(error: Error) { return { error }; }
  static getDerivedStateFromProps(props: { resetKey: unknown }, state: { key: unknown }) {
    return props.resetKey !== state.key ? { error: null, key: props.resetKey, saved: "" } : null;
  }
  componentDidCatch(error: Error) { console.error(error); }
  render() {
    const { error, saved } = this.state;
    if (!error) return this.props.children;
    const { noun, onUndo, onSave, onBack } = this.props;
    const fetching = isLoadFailure(error.message);
    const save = async () => {
      if (!onSave) return;
      this.setState({ saved: "saving" });
      const ok = await onSave().catch(() => false);
      this.setState({ saved: ok ? "saved" : "failed" });
    };
    return (
      <div className="edit-screen edit-failed" role="alert">
        <div className="edit-failed-box">
          <TriangleAlert size={22} aria-hidden="true" />
          <h1>The editing screen could not show this</h1>
          {/* a part that could not be fetched is no fault of the last change: undoing it would throw work away for nothing */}
          {fetching
            ? <p>A part of the screen could not be fetched from the portal. <b>Your changes are still here.</b> Check your connection and try again, or save the draft first.</p>
            : <p>This is a fault in the portal, not in your work. <b>Your changes are still here.</b> Undoing the last change usually brings the screen back; you can also try again or save the draft first.</p>}
          <div className="edit-failed-actions">
            {onUndo && !fetching && <button className="btn primary" onClick={onUndo}><Undo2 size={15} />Undo the last change</button>}
            <button className={`btn ${onUndo && !fetching ? "" : "primary"}`} onClick={() => this.setState({ error: null, saved: "" })}><RotateCcw size={15} />Try again</button>
            {onSave && saved !== "saved" && <button className="btn" disabled={saved === "saving"} onClick={save}><Save size={15} />{saved === "saving" ? "Saving…" : "Save draft"}</button>}
            <button className="btn ghost" onClick={onBack}><ArrowLeft size={15} />Back to reading this {noun}</button>
          </div>
          {!onSave && <Alert tone="success">Everything is saved: nothing on this screen is lost.</Alert>}
          {saved === "failed" && <Alert tone="warning">The draft could not be saved yet. Undo the last change or try again, then save.</Alert>}
          <details className="edit-failed-detail"><summary>What went wrong, for the people who run the portal</summary><code>{error.message}</code></details>
        </div>
      </div>
    );
  }
}

/**
 * Every save is a version. The list shows who saved what and when, with the note they left;
 * each version can be compared with the one before it, and editors can bring one back.
 */
export function HistoryDialog<T>({ kind, id, title, onRestore, onClose, draftKept }: {
  kind: TargetKind; id: string; title: string; onRestore?: (doc: T, version: number) => void; onClose: () => void;
  /** The changes are kept in a working draft, which is not one of the versions: say so. */
  draftKept?: boolean;
}) {
  const [versions, setVersions] = useState<DocVersion[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [changes, setChanges] = useState<Record<number, Change[] | string>>({});
  // the same words as the Publish dialog, with the old and the new value where it has them
  const [lines, setLines] = useState<Record<number, string[]>>({});
  const { catalog } = useCatalog();
  const load = () => { setError(""); loadHistory(kind, id).then(setVersions, (e) => setError(e.message)); };
  useEffect(load, [kind, id]); // eslint-disable-line react-hooks/exhaustive-deps

  const previousOf = (v: DocVersion) => versions?.find((x) => x.version < v.version && !x.deleted);
  const show = async (v: DocVersion) => {
    setError("");
    if (open === v.version) return setOpen(null);
    setOpen(v.version);
    if (changes[v.version]) return;
    const before = previousOf(v);
    // readers do not get the versions that were drafts, so for them the first one listed is the first
    if (!before) return setChanges((all) => ({ ...all, [v.version]: "This is the first version that was published." }));
    try {
      const [a, b] = await Promise.all([loadVersion<unknown>(kind, id, before.version), loadVersion<unknown>(kind, id, v.version)]);
      setChanges((all) => ({ ...all, [v.version]: compare(kind, a, b, catalog) }));
      {
        try { const l = publishLines(kind, a as never, b as never, catalog); setLines((all) => ({ ...all, [v.version]: l })); } catch { /* the plain list stays */ }
      }
    } catch (e) {
      const why = e instanceof ApiError && e.status === 404
        ? "One of the two versions was a draft you cannot open, so there is nothing to compare."
        : `The comparison could not be loaded: ${e instanceof Error ? e.message : String(e)} Press “What changed” again to retry.`;
      setChanges((all) => (e instanceof ApiError && e.status === 404 ? { ...all, [v.version]: why } : all));
      if (!(e instanceof ApiError && e.status === 404)) { setOpen(null); setError(why); }
    }
  };
  const restore = async (v: number) => {
    setError("");
    try { onRestore?.(await loadVersion<T>(kind, id, v), v); } catch (e) { setError((e as Error).message); }
  };
  const detail = (v: DocVersion): ReactNode => {
    const c = changes[v.version];
    if (!c) return <p className="muted">Looking…</p>;
    if (typeof c === "string") return <p className="muted">{c}</p>;
    const l = lines[v.version];
    return <><p className="muted small">Compared with version {previousOf(v)?.version}: {summarize(c)}.</p>
      {l && c.length ? <ul className="change-list publish-list">{l.map((x, i) => <li key={i}>{x}</li>)}</ul> : <ChangeList changes={c} />}</>;
  };
  return (
    <Modal wide className="versions-dialog" title={`Versions of “${title}”`}
      subtitle={onRestore
        ? `Every save is a version, drafts saved before the first publication too; the versions readers saw are marked Published.${draftKept ? " Your saved draft of unpublished changes is not listed." : ""} Restoring one puts it into your draft on this screen: nothing is kept until you save the draft, and readers see nothing until you publish.`
        : "Every save is stored as a version: who stored it, when, and what they said about it."}
      onClose={onClose} footer={<><span className="spacer" /><button className="btn" onClick={onClose}>Close</button></>}>
      {error && (versions ? <Alert tone="problem">{error}</Alert> : <LoadError what="The versions could not be loaded." error={error} onRetry={load} />)}
      {!versions && !error && <p className="muted">Loading…</p>}
      <ul className="history">
        {versions?.map((v, i) => (
          <li key={v.version} className={open === v.version ? "open" : ""}>
            <div className="history-row">
              <span className="history-n">{v.version}</span>
              <span className="history-text">
                <strong>{v.deleted ? "Deleted" : `Version ${v.version}`}{i === 0 && !v.deleted && <>{" "}<span className="history-current">current</span></>}
                  {/* what readers saw: marked, never only in the note */}
                  {!v.deleted && v.status === "active" && <>{" "}<span className="history-published">Published</span></>}
                  {!v.deleted && v.status === "deprecated" && <>{" "}<span className="history-published retired">Retired</span></>}</strong>
                {v.note && <span className="history-note">{v.note}</span>}
                <em>{versionByText(v)} · stored {when(v.savedAt)}</em>
              </span>
              {/* the first version has nothing before it to compare with */}
              {!v.deleted && !!previousOf(v) && <button className="btn small ghost" aria-expanded={open === v.version} aria-label={`What changed in version ${v.version}`} onClick={() => show(v)}><GitCompare size={14} aria-hidden="true" />What changed</button>}
              {!v.deleted && i > 0 && onRestore && <button className="btn small" aria-label={`Restore version ${v.version}`} onClick={() => restore(v.version)}><RotateCcw size={14} aria-hidden="true" />Restore</button>}
            </div>
            {open === v.version && <div className="history-detail">{detail(v)}</div>}
          </li>
        ))}
      </ul>
      {/* on paper, the versions end with the printed-from line too */}
      <PagePrintFoot title={`Versions of “${title}”`} />
    </Modal>
  );
}
