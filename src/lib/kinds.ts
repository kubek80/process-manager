import type { TargetKind } from "../types";

/**
 * What the two kinds of document are called for people: the data's kind "process" is a pattern
 * (the company says "pattern" for its how-to documents; the data, the API and the code keep
 * "process"). Every sentence built from a kind takes its words from here.
 */
export const KIND_NOUN: Record<TargetKind, { one: string; many: string }> = {
  process: { one: "pattern", many: "patterns" },
  standard: { one: "standard", many: "standards" },
};
/** "pattern" or "standard". */
export const kindNoun = (kind: TargetKind) => KIND_NOUN[kind].one;
/** "patterns" or "standards". */
export const kindNouns = (kind: TargetKind) => KIND_NOUN[kind].many;

/**
 * The order of the places of the top bar and of the Menu: Home (the entrance and the search) first,
 * then standards, services and patterns, then the rest. Wherever the kinds stand side by side as a
 * set (Home's entries, the tabs of the search results, the Guide's overview) they follow it too.
 */
export const PLACE_ORDER = ["home", "standards", "services", "library", "requests", "mine", "teams", "tools", "guide", "admin"] as const;
/** The kinds of document in that order: standards before patterns. */
export const KIND_ORDER: TargetKind[] = ["standard", "process"];
/** Places in PLACE_ORDER; one the list does not know goes last, in the order given. */
export function sortedPlaces<P extends { key: string }>(places: P[]): P[] {
  const at = (k: string) => { const i = (PLACE_ORDER as readonly string[]).indexOf(k); return i < 0 ? PLACE_ORDER.length : i; };
  return places.map((p, i) => ({ p, i })).sort((a, b) => at(a.p.key) - at(b.p.key) || a.i - b.i).map((x) => x.p);
}

/** A word with its article, as a sentence needs it: "an architecture", "an environment", "a tool". */
export const aWord = (word: string): string => `${/^[aeiou]/i.test(word.trim()) ? "an" : "a"} ${word.trim()}`;
