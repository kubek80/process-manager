/**
 * One announcer for the whole app: two live regions, one polite and one assertive, written into
 * index.html so that they exist from the first paint and are never removed (a region born with
 * its words is often not read). Every message a person should hear goes through `announce`: the
 * floating messages (`notify`), the editing screen's messages, "Copied", Undo and Redo, moving and
 * deleting an item, going to the next one with Alt + Page Up / Down, the counts of a search, a save.
 * The same words are not said twice in a row within a moment.
 */

export const ANNOUNCE_IDS = { polite: "announce-polite", assertive: "announce-assertive" } as const;
export type Politeness = keyof typeof ANNOUNCE_IDS;

/** How long the same words are not said again. */
export const REPEAT_MS = 1500;

interface Region { textContent: string | null }
let find: (how: Politeness) => Region | null = (how) => (typeof document === "undefined" ? null : document.getElementById(ANNOUNCE_IDS[how]));
let last = { text: "", how: "polite" as Politeness, at: -Infinity };
let timer: ReturnType<typeof setTimeout> | undefined;

/** Puts words into the lasting live region: emptied first, then filled a moment later, so that the change is heard. */
export function announce(text: string, how: Politeness = "polite", now = Date.now()): boolean {
  const words = text.replace(/\s+/g, " ").trim();
  if (!words) return false;
  if (words === last.text && how === last.how && now - last.at < REPEAT_MS) return false;
  last = { text: words, how, at: now };
  const region = find(how);
  if (!region) return false;
  region.textContent = "";
  clearTimeout(timer);
  timer = setTimeout(() => { region.textContent = words; }, 60);
  return true;
}

/** For tests: where the regions are found, and a fresh start. */
export function announcerForTest(regions: (how: Politeness) => Region | null) {
  find = regions;
  last = { text: "", how: "polite", at: -Infinity };
}
