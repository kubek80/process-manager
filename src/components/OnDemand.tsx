import { createElement, useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import { Alert } from "./Alert";
import { Loading } from "./ui";
import { announce, sentences } from "../lib/announce";
import { focusSoon } from "../lib/focus";

/**
 * The one loader for code that is fetched only when it is needed (the description editor, the
 * formatted skill, the JSON view, the AI dialog, the code map, the pages of the app). A part that
 * cannot be fetched fails alone, in the box that needed it: everything around it stays (Admin's one
 * draft of the lists, the editing screen's fields, a skill as Source), because the box draws
 * `failed`, what can stand in for it, under its message. Try again fetches afresh: a failed fetch is
 * never kept (React's `lazy` keeps it, so Try again never helped). After a second failure the box
 * says that reloading the page will help, and what to do first when there is unsaved work.
 */

type Loaded<P> = { default: ComponentType<P> };

/** What the box that needed a part says when it could not be fetched (`what`: "The editor"). */
export function PartFailed({ what, failures, onRetry, page, unsaved, children }: {
  what: string; failures: number; onRetry: () => void; page?: boolean;
  /** What to do before reloading when there may be unsaved work ("Save the lists first"). */
  unsaved?: string;
  children?: ReactNode;
}) {
  const head = useRef<HTMLHeadingElement>(null);
  const title = `${what} could not be loaded.`;
  const detail = failures < 2
    ? "Could not reach the portal. Check your connection, then try again."
    : `It still could not be loaded. Reloading the page will help.${unsaved ? ` ${unsaved}` : " Anything you have not saved yet is lost when the page reloads, so save it first."}`;
  // said once when it appears, and again after each failed try
  useEffect(() => { announce(sentences(title, detail), "assertive"); }, [failures]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (page) focusSoon(() => head.current); }, [page]);
  const actions = (
    <div className="btn-row">
      <button type="button" className="btn small" onClick={onRetry}><RotateCcw size={14} aria-hidden="true" />Try again</button>
      {failures >= 2 && <button type="button" className="btn small ghost" onClick={() => window.location.reload()}>Reload the page</button>}
      {page && <a className="btn small ghost" href="#/">Back to the start</a>}
    </div>
  );
  if (page) {
    return (
      <div className="page part-failed-page crash">
        <h1 ref={head} tabIndex={-1}>{title.replace(/\.$/, "")}</h1>
        <p className="lead">{detail}</p>
        {actions}
        {children}
      </div>
    );
  }
  return (
    <div className="part-failed">
      <Alert tone="problem" className="load-error" title={title} actions={actions}>{detail}</Alert>
      {children}
    </div>
  );
}

/**
 * A component fetched on demand. `what` names the part for its message; the component it gives
 * takes the part's own props and, besides them, `failed`: what stands in for it when it cannot be
 * fetched, and `unsaved`: what to do before reloading.
 */
export function onDemand<P extends object>(fetch: () => Promise<Loaded<P>>, what: string, options: {
  page?: boolean; loading?: ReactNode;
  /** The named export of the file that is the part (a file of several parts); its default when left out. */
  pick?: string;
  /** What the loading and the failure stand in (a dialog's frame, so that it can be closed). */
  frame?: (content: ReactNode, props: P) => ReactNode;
} = {}) {
  let loaded: ComponentType<P> | null = null;
  let pending: Promise<ComponentType<P>> | null = null;
  let failedAt = "", tries = 0;
  // A browser keeps a failed fetch of a module under its address, so asking for the same address
  // again fails again without asking the portal: a new try asks for the file the failure named,
  // under an address of its own. The `pick` of the part from that file is the one `fetch` makes.
  const again = () => import(/* @vite-ignore */ `${failedAt}${failedAt.includes("?") ? "&" : "?"}try=${++tries}`) as Promise<Record<string, unknown>>;
  const load = () => (pending ??= (failedAt ? again().then((m) => fromFile(m)) : fetch()).then(
    (m) => (loaded = m.default),
    (e: unknown) => {
      pending = null; // never kept: the next try fetches again
      const named = String((e as Error)?.message ?? e).match(/(https?:\/\/\S+?\.js)/);
      if (named) failedAt = named[1];
      throw e;
    },
  ));
  // the part as the file gives it: its default, or the one named export `fetch` picks from it
  let pickName = "";
  const fromFile = (m: Record<string, unknown>): Loaded<P> => ({ default: (pickName ? m[pickName] : m.default) as ComponentType<P> });
  function OnDemand(props: P & { failed?: ReactNode; unsaved?: string }) {
    const [, setDone] = useState(0);
    const [failures, setFailures] = useState(0);
    const [trying, setTrying] = useState(true);
    useEffect(() => {
      if (loaded || !trying) return;
      let live = true;
      load().then(() => { if (live) { setTrying(false); setDone((n) => n + 1); } }, () => { if (live) { setTrying(false); setFailures((n) => n + 1); } });
      return () => { live = false; };
    }, [trying]);
    if (loaded) {
      const { failed: _f, unsaved: _u, ...own } = props;
      void _f; void _u;
      // after Try again worked, the keyboard goes to the start of what came (not to some link inside it)
      return failures > 0 ? <><RetriedStart what={what} />{createElement(loaded, own as P)}</> : createElement(loaded, own as P);
    }
    const framed = (c: ReactNode) => <>{options.frame ? options.frame(c, props) : c}</>;
    if (trying || failures === 0) return framed(options.loading ?? <Loading page={options.page} />);
    return framed(<PartFailed what={what} failures={failures} page={options.page} unsaved={props.unsaved} onRetry={() => setTrying(true)}>{props.failed}</PartFailed>);
  }
  pickName = options.pick ?? "";
  OnDemand.preload = () => load().catch(() => undefined);
  return OnDemand;
}

/** The start of a part that came after Try again: it takes the keyboard and says it came. */
function RetriedStart({ what }: { what: string }) {
  const here = useRef<HTMLSpanElement>(null);
  useEffect(() => { focusSoon(() => here.current); announce(`${what.replace(/^The /, "The ")} is loaded.`); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <span ref={here} tabIndex={-1} className="sr-only">{what} is loaded.</span>;
}
