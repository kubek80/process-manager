/**
 * Where the keyboard is, for the whole app (installed once, `installFocusRules`):
 *
 * - Focus is never under a stuck bar: `--stuck-top` / `--stuck-bottom` follow the real heights of
 *   what is stuck to the top (the top bar, Admin's save bar) and the bottom of the window, and the
 *   page's `scroll-padding` (styles.css) keeps whatever takes focus clear of them.
 * - Focus is never lost: when the element that had the keyboard is taken off the page by what it
 *   did (a switch drawn again, a chip removed, a menu closed), the keyboard goes to the same control
 *   drawn again (`data-focus-key`, else its role and name), else to the nearest place still there
 *   that names a fallback (`data-focus-fallback`), else to the first control around it. Actions that
 *   know better hand it on themselves with `focusSoon`.
 * - A new page (another address that is not the same page changed in place) puts the keyboard on
 *   its h1, or, coming back with Back or Forward, on what had it when the person left.
 */

/** Finds a control for a moment (it may be drawn a little later) and gives it the keyboard. */
export function focusSoon(find: () => HTMLElement | null | undefined, options: { scroll?: boolean; tries?: number;
  /** Give up when the person put the keyboard on another field meanwhile (never take it back from them). */
  unlessMoved?: boolean } = {}) {
  let tries = options.tries ?? 20;
  const from = typeof document !== "undefined" ? document.activeElement : null;
  const attempt = () => {
    const now = document.activeElement;
    if (options.unlessMoved && now && now !== from && now !== document.body && now.isConnected) return;
    const el = find();
    if (!el || !el.isConnected) { if (tries-- > 0) setTimeout(attempt, 30); return; }
    el.focus({ preventScroll: !options.scroll });
  };
  requestAnimationFrame(() => requestAnimationFrame(attempt));
}

const FOCUSABLE = "a[href], button, input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex='-1']), [contenteditable='true']";
const lost = () => !document.activeElement || document.activeElement === document.body;
const nameOf = (el: Element) => (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 120);
const roleOf = (el: Element) => el.getAttribute("role") || el.tagName.toLowerCase();

/** What identifies a control drawn again: its focus key, or its id, or its role and name. */
interface Identity { key?: string; id?: string; role: string; name: string }
const identityOf = (el: Element): Identity => ({ key: el.getAttribute("data-focus-key") ?? undefined, id: el.id || undefined, role: roleOf(el), name: nameOf(el) });
function findAgain(who: Identity, within: ParentNode = document): HTMLElement | null {
  if (who.key) { const k = within.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(who.key)}"]`); if (k) return k; }
  if (who.id) { const k = document.getElementById(who.id); if (k) return k; }
  for (const el of within.querySelectorAll<HTMLElement>(FOCUSABLE)) if (roleOf(el) === who.role && nameOf(el) === who.name && el.offsetParent !== null) return el;
  return null;
}

/** The places around each control that had the keyboard, for when it is gone. */
const chainOf = new WeakMap<Element, Element[]>();
/**
 * Gives the keyboard to the place nearest a control that is gone (a menu item whose dialog closed):
 * a fallback it names (`data-focus-fallback`), else the first control of the nearest place still there.
 */
export function focusNear(gone: Element): boolean {
  const from = chainOf.get(gone) ?? [];
  for (const n of from) {
    if (!n.isConnected) continue;
    const fb = n.getAttribute("data-focus-fallback");
    const named = fb ? n.querySelector<HTMLElement>(fb) ?? document.querySelector<HTMLElement>(fb) : null;
    const first = named ?? n.querySelector<HTMLElement>(FOCUSABLE);
    if (first) { first.focus({ preventScroll: true }); return true; }
  }
  return false;
}

let routeAt = 0;
/** Says that the page changed: the keeper leaves the keyboard to the new page. */
export function pageChanged() { routeAt = Date.now(); }

function keeper() {
  let left: Element | null = null, chain: Element[] = [], who: Identity | null = null;
  document.addEventListener("focusin", (e) => {
    const t = e.target as Element;
    left = t; who = identityOf(t);
    chain = [];
    for (let n = t.parentElement; n && n !== document.body; n = n.parentElement) chain.push(n);
    chainOf.set(t, chain);
  }, true);
  document.addEventListener("focusout", (e) => {
    if ((e as FocusEvent).relatedTarget) return;
    const was = left, from = chain, id = who, at = Date.now();
    let tries = 25; // what is drawn again may come a moment later (a panel that loads)
    const settle = () => {
      if (!was || !lost() || routeAt >= at) return;
      // still there and usable: the person moved away on purpose (a click on the page)
      if (was.isConnected && !(was as HTMLButtonElement).disabled) return;
      const near = from.find((n) => n.isConnected);
      const again = id && (findAgain(id, near ?? document) ?? findAgain(id));
      if (again) { again.focus({ preventScroll: true }); return; }
      if (id?.key && tries-- > 0) { setTimeout(settle, 40); return; }
      for (const n of from) {
        if (!n.isConnected) continue;
        const fb = n.getAttribute("data-focus-fallback");
        const named = fb ? n.querySelector<HTMLElement>(fb) ?? document.querySelector<HTMLElement>(fb) : null;
        if (named) { named.focus({ preventScroll: true }); return; }
      }
      const box = near ?? document.querySelector("main");
      const first = box?.querySelector<HTMLElement>(FOCUSABLE);
      (first ?? (box as HTMLElement | null))?.focus?.({ preventScroll: true });
    };
    requestAnimationFrame(() => requestAnimationFrame(settle));
  }, true);
}

/** What had the keyboard on each address, for coming back with Back or Forward. */
const leftFrom = new Map<string, Identity>();
/** How long a new page may take to arrive (its code, its content) before its heading takes the keyboard. */
export const NEW_PAGE_WAIT_MS = 8000;

/**
 * The page's main heading takes the keyboard on a new page; coming back, what had it. A page whose
 * code or content comes late is waited for (seconds, not a few tries), unless the person or the page
 * has moved the keyboard meanwhile; the heading it focuses is brought into view (a page that scrolls
 * to the entry it shows may have left its heading above the window).
 */
export function focusNewPage(address: string) {
  pageChanged();
  const from = document.activeElement;
  const until = Date.now() + NEW_PAGE_WAIT_MS;
  const attempt = () => {
    const now = document.activeElement;
    // the page took it itself (a step's panel), or the person went on meanwhile
    if (now && now !== document.body && now.isConnected && (now !== from || now.closest("main, #main"))) return;
    const main = document.querySelector("main, #main");
    const before = leftFrom.get(address);
    const again = before && main && findAgain(before, main);
    const h1 = again ? null : document.querySelector<HTMLElement>("main h1, #main h1");
    const target = again ?? h1;
    if (!target || (h1 && !h1.offsetParent && h1.getClientRects().length === 0)) {
      if (Date.now() < until) setTimeout(attempt, 50);
      return;
    }
    if (h1 && !h1.hasAttribute("tabindex")) h1.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });
    const r = target.getBoundingClientRect();
    const top = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    if (r.top < top || r.bottom > innerHeight) target.scrollIntoView({ block: "nearest" });
  };
  requestAnimationFrame(() => requestAnimationFrame(attempt));
}

/** What sticks across the page's width, to the top or the bottom of the window. */
export const STUCK = ".topbar, .tabs-row, .cat-toolbar.with-save, .cm-readbar, .guide-contents-bar, .theme-save, .viewas-band, [data-stuck]";
/** The heights of what is stuck to the top and the bottom of the window, for the page's scroll padding. */
function stuckBars() {
  const root = document.documentElement;
  let top = -1, bottom = -1;
  const measure = () => {
    let t = 0, b = 0;
    for (const el of document.querySelectorAll<HTMLElement>(STUCK)) {
      const s = getComputedStyle(el);
      if ((s.position !== "sticky" && s.position !== "fixed") || el.offsetParent === null && s.position !== "fixed") continue;
      const r = el.getBoundingClientRect();
      if (s.position === "fixed") {
        // a fixed bar's computed top is always a length, also for one fixed to the bottom (the
        // View-as band): where it really is decides, by its rectangle against the window
        if (r.height === 0 || r.bottom <= 0 || r.top >= innerHeight) continue;
        if (r.top + r.height / 2 > innerHeight / 2) b = Math.max(b, innerHeight - r.top);
        else t = Math.max(t, r.bottom);
      } else if (s.top !== "auto") t = Math.max(t, parseFloat(s.top) + r.height);
      else if (s.bottom !== "auto") b = Math.max(b, parseFloat(s.bottom) + r.height);
    }
    if (t !== top) { top = t; root.style.setProperty("--stuck-top", `${Math.ceil(t)}px`); }
    if (b !== bottom) { bottom = b; root.style.setProperty("--stuck-bottom", `${Math.ceil(b)}px`); }
  };
  measure();
  let queued = false;
  const later = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; measure(); }); };
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  window.addEventListener("resize", later);
  // and just before the keyboard moves, so the padding is right for the element it lands on
  document.addEventListener("keydown", (e) => { if (e.key === "Tab") measure(); }, true);
}

/**
 * After the keyboard moved, the element it landed on is brought wholly into view if the browser left
 * part of it outside the window or under a stuck bar (a box that scrolls inside a page that scrolls).
 */
function keepInView() {
  let keyed = false;
  document.addEventListener("keydown", (e) => { keyed = e.key === "Tab" || e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End"; }, true);
  document.addEventListener("mousedown", () => { keyed = false; }, true);
  document.addEventListener("focusin", (e) => {
    if (!keyed) return;
    const el = e.target as HTMLElement;
    requestAnimationFrame(() => {
      if (document.activeElement !== el) return;
      const r = el.getBoundingClientRect();
      if (r.height > innerHeight * 0.6) return;
      const css = getComputedStyle(document.documentElement);
      const top = parseFloat(css.getPropertyValue("--stuck-top")) || 0, bottom = parseFloat(css.getPropertyValue("--stuck-bottom")) || 0;
      // cut by a strip that scrolls sideways (the Admin strip, the lists' tabs) or by the window's edge
      let cut = r.left < 0 || r.right > innerWidth;
      for (let n = el.parentElement; n && !cut; n = n.parentElement) {
        if (n.scrollWidth > n.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(n).overflowX)) { const b = n.getBoundingClientRect(); cut = r.left < b.left || r.right > b.right; }
      }
      if (cut || r.top < top || r.bottom > innerHeight - bottom) el.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  }, true);
}

let installed = false;
/** Installs the three rules once, when the app starts. */
export function installFocusRules() {
  if (installed || typeof document === "undefined") return;
  installed = true;
  keeper();
  stuckBars();
  keepInView();
  window.addEventListener("hashchange", (e) => {
    const active = document.activeElement;
    if (active && active !== document.body && e.oldURL) leftFrom.set(new URL(e.oldURL).hash || "#/", identityOf(active));
  });
}
