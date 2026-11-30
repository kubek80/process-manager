import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { formatDate, formatDateTime } from "./dates";

/** Whether a media query matches now, following it as the window changes. */
export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const m = window.matchMedia?.(query);
    if (!m) return;
    setOn(m.matches);
    const change = () => setOn(m.matches);
    m.addEventListener?.("change", change);
    return () => m.removeEventListener?.("change", change);
  }, [query]);
  return on;
}

/** Where a process page's reader actions (feedback, upvote, bookmark, share) sit on the tab row instead of in the head. */
export const ACTIONS_ON_TABS = "(min-width: 1000px)";
/** A phone: a process opens on its checklist. */
export const PHONE = "(max-width: 599px)";

/**
 * Which tab a process page shows when it is opened: on a phone the map shows little more than a
 * step at a time, so arriving at the map without a step named opens the checklist instead (the map
 * stays one tap away). `null`: stay where the address says.
 */
export function arrivalTab(tab: string, item: string | undefined, phone: boolean): "list" | null {
  return phone && tab === "flow" && !item ? "list" : null;
}

/**
 * True while the page is being printed (or shown as print media). A process page prints its
 * checklist whatever tab is open, a standard every requirement: the page draws that version
 * before the browser lays out the paper, so it is drawn at once (flushSync) in `beforeprint`.
 */
export function usePrinting(): boolean {
  const [printing, setPrinting] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.("print").matches);
  useEffect(() => {
    const on = () => flushSync(() => setPrinting(true));
    const off = () => setPrinting(false);
    const media = window.matchMedia?.("print");
    const change = (e: MediaQueryListEvent) => (e.matches ? on() : off());
    window.addEventListener("beforeprint", on);
    window.addEventListener("afterprint", off);
    media?.addEventListener?.("change", change);
    return () => {
      window.removeEventListener("beforeprint", on);
      window.removeEventListener("afterprint", off);
      media?.removeEventListener?.("change", change);
    };
  }, []);
  return printing;
}

/**
 * The last line of a printed process or standard: which one, which version, when its content last
 * changed, and when and from where it was printed, so that a paper copy can be traced and told apart
 * from a newer one. e.g. "Request a GCP project · Version 3 · content changed 2026-11-13 ·
 * printed 2026-11-20 10:04 from https://…/#/p/request-gcp-project".
 */
export function printedLine(o: { title: string; version?: number; changed?: string; printedAt: Date | string; address?: string }): string {
  return [
    o.title || "(no name yet)",
    o.version ? `Version ${o.version}` : "",
    o.changed ? `content changed ${formatDate(o.changed)}` : "",
    `printed ${formatDateTime(typeof o.printedAt === "string" ? o.printedAt : o.printedAt.toISOString())}${o.address ? ` from ${o.address}` : ""}`,
  ].filter(Boolean).join(" · ");
}

/** The part of the browser's `document.fonts` that `watchFonts` uses. */
export interface FontSetLike {
  status?: string;
  ready?: Promise<unknown>;
  addEventListener?: (type: "loadingdone", f: () => void) => void;
  removeEventListener?: (type: "loadingdone", f: () => void) => void;
}

/**
 * Calls `loaded` once the fonts that were still loading have arrived (`ready`), and again each
 * time a font arrives later (`loadingdone`, e.g. Roboto chosen under Theming), so that text
 * measured in code can be measured again in the font really shown. Nothing is called when every
 * font had already arrived: no second measurement, no visible jump. Returns the way to stop.
 */
export function watchFonts(fonts: FontSetLike | undefined, loaded: () => void): () => void {
  if (!fonts) return () => {};
  let live = true;
  const done = () => { if (live) loaded(); };
  if (fonts.status === "loading") fonts.ready?.then(done, () => {});
  fonts.addEventListener?.("loadingdone", done);
  return () => { live = false; fonts.removeEventListener?.("loadingdone", done); };
}

/** A number that grows each time fonts have arrived (`watchFonts`): read it to measure text again. */
export function useFontsLoaded(): number {
  const [n, setN] = useState(0);
  useEffect(() => watchFonts(typeof document !== "undefined" ? (document.fonts as FontSetLike | undefined) : undefined, () => setN((x) => x + 1)), []);
  return n;
}

/** The font family the page is set in (`--font-family`, which follows Theming), for measuring text in code. */
export function pageFontFamily(): string {
  if (typeof document === "undefined" || typeof getComputedStyle === "undefined") return "sans-serif";
  const root = getComputedStyle(document.documentElement).getPropertyValue("--font-family").trim();
  return root || getComputedStyle(document.body).fontFamily || "sans-serif";
}

/**
 * How the top bar fits its width, in this order: everything with the person's name beside their
 * avatar; else without that name (it gives way first, and only when it has to); else the places go
 * into the Menu (besides below 1120 pixels, where the CSS folds them always). The portal's name is
 * never cut to make the places fit. Widths in pixels: `name` is the portal's whole name, `brand` the
 * rest of the brand (its logo and gap), `places` the row of places with its margin, `rest` the other
 * parts of the bar without the person's name (the theme switch, the account), `person` what the
 * person's name adds to the account button, `gaps` the gaps between the parts and `padding` the bar's own.
 */
/** Pixels the top bar keeps free before it lets something go. */
export const SPARE = 8;

export function barLayout(w: { bar: number; brand: number; name: number; places: number; rest: number; person: number; gaps: number; padding: number }): { person: boolean; folded: boolean } {
  // a few pixels to spare: what is measured is rounded, and a bar that only just fits looks crammed
  const base = w.brand + w.name + w.places + w.rest + w.gaps + w.padding, room = w.bar - SPARE;
  if (base + w.person <= room) return { person: true, folded: false };
  if (base <= room) return { person: false, folded: false };
  return { person: false, folded: true };
}

/**
 * Follows `barLayout` for the top bar: measures it as it is laid out (the places and the person's
 * name stay laid out, unseen, while they are left out, so that the bar knows when they fit again)
 * and again whenever it, its name, its places or the account change size.
 */
export function useBarFolds(bar: React.RefObject<HTMLElement | null>, deps: unknown[]): { person: boolean; folded: boolean } {
  const [state, setState] = useState({ person: true, folded: false });
  useEffect(() => {
    const el = bar.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const check = () => {
      const brand = el.querySelector<HTMLElement>(":scope > .brand"), nav = el.querySelector<HTMLElement>(":scope > .nav");
      if (!brand || !nav) return;
      const name = brand.querySelector<HTMLElement>(".brand-name");
      const shown = name && getComputedStyle(name).display !== "none";
      const s = getComputedStyle(el);
      const gap = parseFloat(s.columnGap) || 0;
      // the parts of the bar as it is with its places: everything but the Menu; below 1120 pixels, where
      // the CSS always folds the places, the Menu is what stands in their place
      const cssFolded = getComputedStyle(nav).display === "none";
      const parts = [...el.children].filter((c) => (cssFolded || !c.classList.contains("menu-box")) && getComputedStyle(c).display !== "none");
      // the person's name: its own width and the gap before it, whether it is shown or kept unseen
      const user = el.querySelector<HTMLElement>(".user-name"), button = user?.parentElement;
      const userShown = !!user && getComputedStyle(user).position !== "absolute" && getComputedStyle(user).display !== "none";
      const person = user && button ? user.getBoundingClientRect().width + (parseFloat(getComputedStyle(button).columnGap) || 0) + 7 : 0; // 7: the button's wider end padding with a name
      // the spacer takes what is left over: its gaps count, its width does not
      const rest = parts.filter((c) => c !== brand && c !== nav && !c.classList.contains("spacer")).reduce((n, c) => n + c.getBoundingClientRect().width, 0) - (userShown ? person : 0);
      const nameBox = shown ? name!.getBoundingClientRect().width : 0;
      const next = barLayout({
        bar: el.clientWidth, padding: parseFloat(s.paddingLeft) + parseFloat(s.paddingRight), gaps: Math.max(0, parts.length - 1) * gap,
        brand: brand.getBoundingClientRect().width - nameBox, name: shown ? name!.scrollWidth : 0,
        places: nav.scrollWidth + (parseFloat(getComputedStyle(nav).marginLeft) || 0), rest, person,
      });
      setState((was) => (was.person === next.person && was.folded === next.folded ? was : next));
    };
    check();
    const watch = new ResizeObserver(check);
    watch.observe(el);
    el.querySelectorAll(":scope > .brand, :scope > .nav, .user-btn").forEach((c) => watch.observe(c));
    document.fonts?.ready.then(check).catch(() => undefined);
    return () => watch.disconnect();
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}
