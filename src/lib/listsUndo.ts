import { sameValue } from "./draftState";
import type { Catalog } from "../types";

/**
 * What Undo or Redo did to the lists (Admin › Teams, Tools, Services), in the words of
 * `steppedMessage`: the entry it touched (its list and id, to bring it into view in its place) and
 * a sentence ("Penetration test: other names as before."). Null when nothing of an entry changed.
 */
export interface ListsStep { list: keyof Catalog; id: string; sentence: string; /** The entry the step took away (its add undone, its removal redone). */ gone?: string }

const FIELD: Record<string, string> = {
  name: "name", alsoCalled: "other names", summary: "summary", description: "description", team: "team", form: "request form",
  formLabel: "words of the button", contacts: "contact details", contact: "contact details", pillar: "pillar", tribe: "tribe",
  domain: "domain", symbol: "picture", icon: "icon", url: "link",
};
const same = sameValue; // whatever the order of the keys
const named = (e: { id: string; name?: string }) => (e.name?.trim() ? e.name.trim() : `The entry with the id “${e.id}”`);

export function listsStep(dir: "undo" | "redo", before: Catalog, after: Catalog): ListsStep | null {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])] as (keyof Catalog)[];
  for (const list of keys) {
    const was = (Array.isArray(before[list]) ? before[list] : []) as { id: string; name?: string }[];
    const now = (Array.isArray(after[list]) ? after[list] : []) as { id: string; name?: string }[];
    if (same(was, now)) continue;
    for (const e of now) {
      const old = was.find((x) => x.id === e.id);
      if (!old) return { list, id: e.id, sentence: dir === "undo" ? `${named(e)} is back.` : `${named(e)} is added again.` };
      if (same(old, e)) continue;
      const fields = [...new Set([...Object.keys(old), ...Object.keys(e)])].filter((k) => !same((old as Record<string, unknown>)[k], (e as Record<string, unknown>)[k]));
      const words = fields.map((k) => FIELD[k] ?? k).join(", ");
      return { list, id: e.id, sentence: dir === "undo" ? `${named(e)}: ${words} as before.` : `${named(e)}: ${words} changed again.` };
    }
    const gone = was.find((x) => !now.some((e) => e.id === x.id));
    if (gone) return { list, id: now[0]?.id ?? "", gone: gone.id, sentence: dir === "undo" ? `${named(gone)} is gone again.` : `${named(gone)} is removed again.` };
    // only the order changed
    return { list, id: now[0]?.id ?? "", sentence: dir === "undo" ? "The order is as before." : "The order is changed again." };
  }
  return null;
}
