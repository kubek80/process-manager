import { describe, expect, it } from "vitest";
import { mergeLists } from "../mergeLists";
import { listsStep } from "../listsUndo";
import type { Catalog } from "../../types";

const base = { tools: [{ id: "a", name: "A" }, { id: "b", name: "B", summary: "b" }], teams: [{ id: "t", name: "T" }] };

describe("two people changing the lists at once", () => {
  it("keeps both when no entry was changed by both", () => {
    const mine = { ...base, tools: [...base.tools, { id: "c", name: "C" }] };
    const theirs = { ...base, teams: [{ id: "t", name: "Team T" }] };
    const m = mergeLists(base, mine, theirs);
    expect(m.conflicts).toEqual([]);
    expect(m.merged).toEqual({ tools: [...base.tools, { id: "c", name: "C" }], teams: [{ id: "t", name: "Team T" }] });
    expect(m.mine).toEqual([{ list: "tools", id: "c", name: "C", how: "added" }]);
    expect(m.theirs).toEqual([{ list: "teams", id: "t", name: "Team T", how: "changed" }]);
  });
  it("merges one entry changed in different fields; the same field changed differently is a conflict named by entry and field", () => {
    const mine = { ...base, tools: [base.tools[0], { ...base.tools[1], summary: "mine" }] };
    const theirs = { ...base, tools: [base.tools[0], { ...base.tools[1], name: "Bee" }] };
    expect(mergeLists(base, mine, theirs).merged.tools).toEqual([base.tools[0], { id: "b", name: "Bee", summary: "mine" }]);
    const both = mergeLists(base, mine, { ...base, tools: [base.tools[0], { ...base.tools[1], summary: "theirs" }] });
    expect(both.conflicts).toEqual([{ list: "tools", id: "b", name: "B", fields: ["summary"] }]);
  });
  it("a removal meets a change as a conflict; a removal of an untouched entry goes through", () => {
    const removedByMe = mergeLists(base, { ...base, tools: [base.tools[1]] }, base);
    expect(removedByMe.merged.tools).toEqual([base.tools[1]]);
    const changedByThem = mergeLists(base, { ...base, tools: [base.tools[1]] }, { ...base, tools: [{ id: "a", name: "AA" }, base.tools[1]] });
    expect(changedByThem.conflicts.map((c) => c.id)).toEqual(["a"]);
  });
  it("puts my new entry after the entry it followed", () => {
    const mine = { ...base, tools: [base.tools[0], { id: "n", name: "N" }, base.tools[1]] };
    const theirs = { ...base, tools: [{ id: "z", name: "Z" }, ...base.tools] };
    expect((mergeLists(base, mine, theirs).merged.tools as { id: string }[]).map((t) => t.id)).toEqual(["z", "a", "n", "b"]);
  });
});

describe("entries are compared by value, whatever the order of their keys", () => {
  // the lists as an import, a seed or a group's page stored them, and as the app writes them
  const stored = { paths: [{ id: "greenfield", name: "Greenfield", symbol: "sprout", alsoCalled: ["new build"] }], teams: [{ id: "t", name: "T", contacts: { slack: "#t" }, description: "d" }] };
  const loaded = { paths: [{ alsoCalled: ["new build"], id: "greenfield", symbol: "sprout", name: "Greenfield" }], teams: [{ description: "d", id: "t", contacts: { slack: "#t" }, name: "T" }] };
  it("nothing changed is nothing changed", () => {
    const m = mergeLists(stored, loaded, stored);
    expect(m.mine).toEqual([]);
    expect(m.theirs).toEqual([]);
    expect(m.conflicts).toEqual([]);
  });
  it("only the real changes are named, on each side", () => {
    const mine = { ...loaded, teams: [{ ...loaded.teams[0], description: "mine" }] };
    const theirs = { ...stored, paths: [{ ...stored.paths[0], name: "Green field" }] };
    const m = mergeLists(stored, mine, theirs);
    expect(m.mine.map((x) => x.id)).toEqual(["t"]);
    expect(m.theirs.map((x) => x.id)).toEqual(["greenfield"]);
    expect(m.conflicts).toEqual([]);
  });
  it("Undo says nothing of an entry whose keys only moved", () => {
    expect(listsStep("undo", stored as unknown as Catalog, loaded as unknown as Catalog)).toBeNull();
  });
});

describe("what Undo and Redo of the lists say", () => {
  const c = (tools: object[]) => ({ tools } as unknown as Catalog);
  it("names the entry and the fields", () => {
    expect(listsStep("undo", c([{ id: "p", name: "Penetration test", alsoCalled: ["pentest"] }]), c([{ id: "p", name: "Penetration test" }])))
      .toEqual({ list: "tools", id: "p", sentence: "Penetration test: other names as before." });
    expect(listsStep("redo", c([{ id: "p", name: "P" }]), c([{ id: "p", name: "P", summary: "s" }]))?.sentence).toBe("P: summary changed again.");
  });
  it("an entry back or gone again, by name", () => {
    expect(listsStep("undo", c([]), c([{ id: "p", name: "P" }]))?.sentence).toBe("P is back.");
    expect(listsStep("redo", c([{ id: "p", name: "P" }]), c([]))?.sentence).toBe("P is removed again.");
    expect(listsStep("undo", c([{ id: "p", name: "" }]), c([]))?.sentence).toBe("The entry with the id “p” is gone again.");
  });
  it("nothing of an entry changed: null", () => expect(listsStep("undo", c([{ id: "p" }]), c([{ id: "p" }]))).toBeNull());
});
