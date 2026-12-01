import { sameValue } from "./draftState";
/**
 * Two people changing the lists at once: a three-way merge by entry. `base` is what my changes were
 * made from, `mine` what I have now, `theirs` what is saved now. An entry changed on one side only
 * takes that side (added, changed or removed); the same change on both sides is one change; an
 * entry both changed differently is a conflict, named with the fields each changed. Their order
 * is kept, with my new entries after the entry they followed in my list.
 */
type Entry = { id: string; name?: string } & Record<string, unknown>;
type Lists = Record<string, unknown>;

export interface ListsMerge {
  merged: Lists;
  /** Entries both changed differently: the merge keeps theirs there, and asks. */
  conflicts: { list: string; id: string; name: string; fields: string[] }[];
  /** What each side changed, by list and entry (for saying it). */
  mine: { list: string; id: string; name: string; how: "added" | "changed" | "removed" }[];
  theirs: { list: string; id: string; name: string; how: "added" | "changed" | "removed" }[];
}

const same = sameValue; // whatever the order of the keys
const entries = (v: unknown): Entry[] => (Array.isArray(v) ? v.filter((x): x is Entry => !!x && typeof x === "object" && typeof (x as Entry).id === "string") : []);
const nameOf = (...es: (Entry | undefined)[]) => es.find((e) => e?.name?.trim())?.name?.trim() ?? es.find(Boolean)?.id ?? "";

function changes(list: string, from: Entry[], to: Entry[]) {
  const out: ListsMerge["mine"] = [];
  for (const e of to) { const b = from.find((x) => x.id === e.id); if (!b) out.push({ list, id: e.id, name: nameOf(e), how: "added" }); else if (!same(b, e)) out.push({ list, id: e.id, name: nameOf(e, b), how: "changed" }); }
  for (const b of from) if (!to.some((x) => x.id === b.id)) out.push({ list, id: b.id, name: nameOf(b), how: "removed" });
  return out;
}

export function mergeLists(base: Lists, mine: Lists, theirs: Lists): ListsMerge {
  const merged: Lists = { ...theirs };
  const out: ListsMerge = { merged, conflicts: [], mine: [], theirs: [] };
  const keys = [...new Set([...Object.keys(base), ...Object.keys(mine), ...Object.keys(theirs)])];
  for (const key of keys) {
    const b = base[key], m = mine[key], t = theirs[key];
    const isList = [b, m, t].some(Array.isArray);
    if (!isList) {
      // a value of its own (not a list of entries): one side's change, else theirs and a conflict
      if (same(m, b)) merged[key] = t; else if (same(t, b) || same(m, t)) merged[key] = m;
      else out.conflicts.push({ list: key, id: "", name: key, fields: [] });
      continue;
    }
    const B = entries(b), M = entries(m), T = entries(t);
    out.mine.push(...changes(key, B, M));
    out.theirs.push(...changes(key, B, T));
    const result: Entry[] = [];
    for (const te of T) {
      const be = B.find((x) => x.id === te.id), me = M.find((x) => x.id === te.id);
      if (!be) { result.push(te); continue; } // added by them (or by both: theirs)
      if (!me) {
        // I removed it: gone, unless they changed it meanwhile
        if (same(te, be)) continue;
        out.conflicts.push({ list: key, id: te.id, name: nameOf(te, be), fields: ["removed by you, changed by them"] });
        result.push(te);
        continue;
      }
      if (same(me, be) || same(me, te)) { result.push(te); continue; }
      if (same(te, be)) { result.push(me); continue; }
      // both changed it: field by field where they did not touch the same field
      const fields = [...new Set([...Object.keys(be), ...Object.keys(me), ...Object.keys(te)])];
      const both = fields.filter((f) => !same(me[f], be[f]) && !same(te[f], be[f]) && !same(me[f], te[f]));
      if (both.length) { out.conflicts.push({ list: key, id: te.id, name: nameOf(te, me, be), fields: both }); result.push(te); continue; }
      const one: Entry = { ...te };
      for (const f of fields) if (!same(me[f], be[f])) { if (me[f] === undefined) delete one[f]; else one[f] = me[f]; }
      result.push(one);
    }
    // they removed it: gone, unless I changed it meanwhile (then it is a conflict, and stays removed)
    for (const be of B) if (!T.some((x) => x.id === be.id)) { const me = M.find((x) => x.id === be.id); if (me && !same(me, be)) out.conflicts.push({ list: key, id: be.id, name: nameOf(me, be), fields: ["changed by you, removed by them"] }); }
    // my new entries, after the entry they followed in my list
    M.forEach((me, i) => {
      if (B.some((x) => x.id === me.id) || T.some((x) => x.id === me.id)) return;
      const before = M.slice(0, i).reverse().find((x) => result.some((r) => r.id === x.id));
      const at = before ? result.findIndex((r) => r.id === before.id) + 1 : 0;
      result.splice(at, 0, me);
    });
    merged[key] = result;
  }
  return out;
}
