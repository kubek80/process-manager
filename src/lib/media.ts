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
/** From here the step's or requirement's panel sits beside the page (styles.css, `.with-drawer`); below it covers the page. */
export const DRAWER_BESIDE = "(min-width: 1100px)";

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
/**
 * What a document's page prints: what is on screen. The Skills tab prints the skill (or review agent)
 * shown, Feedback prints the feedback; the map and the checklist print the checklist (the steps in
 * order, which paper can hold), the requirements the requirements.
 */
export function printedView<T extends string>(kind: "process" | "standard", tab: T): "steps" | "doc" | "skills" | "feedback" {
  if (tab === "skills" || tab === "feedback") return tab as "skills" | "feedback";
  return kind === "process" ? "steps" : "doc";
}

export function printedLine(o: { title: string; version?: number; changed?: string; published?: string; reviewed?: string; printedAt: Date | string; address?: string }): string {
  return [
    o.title || "(no name yet)",
    o.version ? `Version ${o.version}` : "",
    o.published ? `first published ${formatDate(o.published)}` : "",
    o.changed ? `content changed ${formatDate(o.changed)}` : "",
    o.reviewed ? `last reviewed ${formatDate(o.reviewed)}` : "",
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
 * Below 1120 pixels, where the places are always behind the Menu: the portal's name is shown whole
 * when it fits beside the Menu; the Menu's word for where the person is gives way first; a name
 * that still does not fit is left out, never cut. `base` is the bar without the name and without
 * that word (logo, Menu, theme switch, account, gaps, padding); `name` and `here` what each adds.
 */
export function menuBarLayout(w: { bar: number; base: number; name: number; here: number }): { name: boolean; here: boolean } {
  const room = w.bar - SPARE;
  if (w.base + w.name + w.here <= room) return { name: true, here: true };
  if (w.base + w.name <= room) return { name: true, here: false };
  // the order is kept: where the person is gives way before the portal's name, never after it
  return { name: false, here: false };
}

/**
 * Follows `barLayout` for the top bar: measures it as it is laid out (the places and the person's
 * name stay laid out, unseen, while they are left out, so that the bar knows when they fit again)
 * and again whenever it, its name, its places or the account change size.
 */
export function useBarFolds(bar: React.RefObject<HTMLElement | null>, deps: unknown[]): { person: boolean; folded: boolean; name: boolean; here: boolean } {
  const [state, setState] = useState({ person: true, folded: false, name: true, here: true });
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
      // the portal's name and the Menu's word for where the person is: laid out unseen while left out
      const inFlow = (e: Element | null | undefined) => !!e && getComputedStyle(e).position !== "absolute";
      const brandGap = parseFloat(getComputedStyle(brand).columnGap) || 0;
      const nameBox = shown && inFlow(name) ? name!.getBoundingClientRect().width + brandGap : 0;
      const nameWidth = shown ? name!.scrollWidth + brandGap : 0;
      const padding = parseFloat(s.paddingLeft) + parseFloat(s.paddingRight), gaps = Math.max(0, parts.length - 1) * gap;
      const brandRest = brand.getBoundingClientRect().width - nameBox;
      const layout = barLayout({
        bar: el.clientWidth, padding, gaps, brand: brandRest, name: nameWidth,
        places: nav.scrollWidth + (parseFloat(getComputedStyle(nav).marginLeft) || 0), rest, person,
      });
      let fit = { name: true, here: true };
      if (cssFolded) {
        const here = el.querySelector<HTMLElement>(".menu-here"), menuBtn = here?.parentElement;
        const hereWidth = here && getComputedStyle(here).display !== "none" ? here.getBoundingClientRect().width + (parseFloat(getComputedStyle(menuBtn!).columnGap) || 0) : 0;
        fit = menuBarLayout({ bar: el.clientWidth, base: brandRest + rest - (inFlow(here) ? hereWidth : 0) + gaps + padding, name: nameWidth, here: hereWidth });
      }
      const next = { ...layout, ...fit };
      setState((was) => (was.person === next.person && was.folded === next.folded && was.name === next.name && was.here === next.here ? was : next));
    };
    check();
    const watch = new ResizeObserver(check);
    watch.observe(el);
    el.querySelectorAll(":scope > .brand, :scope > .nav, .user-btn, .menu-btn").forEach((c) => watch.observe(c));
    document.fonts?.ready.then(check).catch(() => undefined);
    return () => watch.disconnect();
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}
