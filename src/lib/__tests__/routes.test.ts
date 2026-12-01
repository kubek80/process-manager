import { describe, expect, it } from "vitest";
import { forgetUnsaved, guardLeaving, hasUnsaved, href, isLoadFailure, offerSaving, pageTitle, parseRoute, unreachableMessage, unsavedSaver, unsavedWork, type Route } from "../store";
import { blankProcess, blankStandard } from "../edit";

describe("addresses of the code map", () => {
  it("lead back to the overview, a category, a file of it and a search", () => {
    const routes: Route[] = [
      { page: "admin", section: "code" },
      { page: "admin", section: "code", q: "vector index" },
      { page: "admin", section: "code", category: "tables" },
      { page: "admin", section: "code", category: "tables", file: "server/internal/db/migrations/0001_init.sql" },
      { page: "admin", section: "code", category: "look", file: "src/lib/théme (1).ts" },
      { page: "admin", section: "code", category: "tables", at: "table-documents" },
      { page: "admin", section: "code", category: "tables", at: "file-server/internal/db/db.go" },
      { page: "admin", section: "code", category: "saving", file: "server/internal/docs/store.go", at: "req-2" },
    ];
    for (const r of routes) expect(parseRoute(href(r))).toEqual(r);
  });
  it("keep the slashes of a path and encode each part on its own", () => {
    expect(href({ page: "admin", section: "code", category: "saving", file: "server/internal/docs/store.go" })).toBe("#/admin/code/saving/file/server/internal/docs/store.go");
    expect(href({ page: "admin", section: "code", category: "x", file: "a b/c#d.ts" })).toBe("#/admin/code/x/file/a%20b/c%23d.ts");
    expect(href({ page: "admin", section: "code", q: "a&b" })).toBe("#/admin/code?q=a%26b");
    expect(href({ page: "admin", section: "code" })).toBe("#/admin/code");
  });
  it("carry the place a page opens at, only on a category or a file", () => {
    expect(href({ page: "admin", section: "code", category: "saving", file: "server/internal/docs/store.go", at: "req-2" })).toBe("#/admin/code/saving/file/server/internal/docs/store.go?at=req-2");
    expect(href({ page: "admin", section: "code", category: "tables", at: "file-src/a b.ts" })).toBe("#/admin/code/tables?at=file-src%2Fa%20b.ts");
    expect(parseRoute("#/admin/code?at=must-1")).toEqual({ page: "admin", section: "code" });
    expect(parseRoute("#/admin/code/tables?q=x&at=must-1")).toEqual({ page: "admin", section: "code", category: "tables", at: "must-1" });
    expect(parseRoute("#/admin/code/tables?at=")).toEqual({ page: "admin", section: "code", category: "tables" });
  });
  it("keep an unknown category or file, so that the page can say it is not there", () => {
    expect(parseRoute("#/admin/code/nothing-here")).toEqual({ page: "admin", section: "code", category: "nothing-here" });
    expect(parseRoute("#/admin/code/tables/file/no/such.go")).toEqual({ page: "admin", section: "code", category: "tables", file: "no/such.go" });
  });
  it("ignore empty parts, a search on a category and a broken escape", () => {
    expect(parseRoute("#/admin/code/")).toEqual({ page: "admin", section: "code" });
    expect(parseRoute("#/admin/code/tables/file//a//b.go")).toEqual({ page: "admin", section: "code", category: "tables", file: "a/b.go" });
    expect(parseRoute("#/admin/code/tables/file/")).toEqual({ page: "admin", section: "code", category: "tables" });
    expect(parseRoute("#/admin/code?q=%20")).toEqual({ page: "admin", section: "code" });
    expect(parseRoute("#/admin/code/tables/file/100%.go")).toEqual({ page: "admin", section: "code", category: "tables", file: "100%.go" });
  });
  it("name the file in the browser tab", () => {
    expect(pageTitle({ page: "admin", section: "code" }, {}, "Portal")).toBe("Code map · Admin · Portal");
    expect(pageTitle({ page: "admin", section: "code", category: "saving", file: "server/internal/docs/store.go" }, {}, "Portal")).toBe("store.go · Code map · Admin · Portal");
    expect(pageTitle({ page: "admin", section: "system" }, {}, "Portal")).toBe("System · Admin · Portal");
  });
});

describe("addresses", () => {
  const routes: Route[] = [
    { page: "library" }, { page: "standards" }, { page: "catalog", place: "teams" }, { page: "catalog", place: "tools" }, { page: "guide" }, { page: "admin", section: "skills" },
    { page: "process", id: "request-gcp-project", tab: "list" },
    { page: "process", id: "request-gcp-project", tab: "flow", item: "raise-request" },
    { page: "standard", id: "secure-logging", tab: "feedback" },
    { page: "standard", id: "secure-logging", tab: "doc", item: "SEC-LOG-03" },
    { page: "edit-process", id: "request-gcp-project" },
    { page: "edit-process", id: "request-gcp-project", item: "raise-request" },
    { page: "edit-standard", id: "secure-logging" },
    { page: "edit-standard", id: "secure-logging", item: "SEC-LOG-03" },
  ];
  it("lead back to the same place, including the open step or requirement", () => {
    for (const r of routes) expect(parseRoute(href(r))).toEqual(r);
  });
  it("fall back to something sensible", () => {
    expect(parseRoute("")).toEqual({ page: "home" });
    expect(parseRoute("#/nonsense")).toEqual({ page: "nowhere", hash: "#/nonsense" });
    expect(parseRoute("#/processes")).toEqual({ page: "library" });
    expect(parseRoute("#/p/some-process")).toEqual({ page: "process", id: "some-process", tab: "flow" });
    expect(parseRoute("#/s/some-standard")).toEqual({ page: "standard", id: "some-standard", tab: "doc" });
    expect(parseRoute("#/admin")).toEqual({ page: "admin", section: "access" });
    // a requirement id is read without regard to capitals (a mail program may change them)
    expect(parseRoute("#/s/secure-logging/doc/sec-log-02")).toEqual({ page: "standard", id: "secure-logging", tab: "doc", item: "SEC-LOG-02" });
    expect(parseRoute("#/s/secure-logging/edit/sec-log-02")).toEqual({ page: "edit-standard", id: "secure-logging", item: "SEC-LOG-02" });
  });
  it("of the JSON tab, which no longer exists, open the editing screen", () => {
    expect(parseRoute("#/p/some-process/json")).toEqual({ page: "edit-process", id: "some-process" });
    expect(parseRoute("#/s/some-standard/json")).toEqual({ page: "edit-standard", id: "some-standard" });
    expect(href({ page: "process", id: "x", tab: "json" })).toBe("#/p/x/edit");
  });
});

describe("unsaved work", () => {
  it("is only lost by leaving the place where it is edited", () => {
    expect(unsavedWork()).toBeNull();
    const release = guardLeaving("process/demo", "this pattern");
    // other steps on the editing screen of the same process keep the edits
    expect(unsavedWork({ page: "edit-process", id: "demo" })).toBeNull();
    expect(unsavedWork({ page: "edit-process", id: "demo", item: "ask" })).toBeNull();
    // everything else loses them: the reader's page, another process, a list, the guide, signing out
    expect(unsavedWork({ page: "process", id: "demo", tab: "flow" })).toBe("this pattern");
    expect(unsavedWork({ page: "edit-process", id: "other" })).toBe("this pattern");
    expect(unsavedWork({ page: "library" })).toBe("this pattern");
    expect(unsavedWork({ page: "guide" })).toBe("this pattern");
    expect(unsavedWork()).toBe("this pattern");
    release();
    expect(unsavedWork({ page: "library" })).toBeNull();
  });
  it("covers the lists and text in the JSON tab that is not part of the draft", () => {
    const lists = guardLeaving("catalog", "the lists");
    expect(unsavedWork({ page: "admin", section: "lists" })).toBeNull();
    expect(unsavedWork({ page: "admin", section: "access" })).toBe("the lists");
    lists();
    // leaving the JSON tab drops text that has problems, even within the same process
    const json = guardLeaving("process/demo#json", "the JSON of this pattern");
    expect(unsavedWork({ page: "process", id: "demo", tab: "flow" })).toBe("the JSON of this pattern");
    json();
    expect(unsavedWork()).toBeNull();
  });
});

describe("saving before leaving", () => {
  it("is offered when the editing screen can save everything that would be lost", async () => {
    const release = guardLeaving("process/demo", "this pattern");
    expect(unsavedSaver({ page: "library" })).toBeNull(); // nothing offers to save it
    const calls: string[] = [];
    const withdraw = offerSaving("process/demo", async () => { calls.push("saved"); return true; });
    expect(unsavedSaver({ page: "edit-process", id: "demo" })).toBeNull(); // staying loses nothing
    const save = unsavedSaver({ page: "library" });
    expect(save).not.toBeNull();
    expect(await save!()).toBe(true);
    expect(calls).toEqual(["saved"]);
    expect(unsavedSaver()).not.toBeNull(); // signing out
    // text with problems in the JSON cannot be saved: only the two plain choices
    const json = guardLeaving("process/demo#json", "the JSON of this pattern");
    expect(unsavedSaver({ page: "library" })).toBeNull();
    json();
    withdraw();
    expect(unsavedSaver({ page: "library" })).toBeNull();
    release();
  });
  it("says when the save was refused, so that the person stays", async () => {
    const release = guardLeaving("standard/x", "this standard");
    const withdraw = offerSaving("standard/x", async () => false);
    expect(await unsavedSaver({ page: "guide" })!()).toBe(false);
    withdraw(); release();
  });
});

describe("something new takes its address from its name", () => {
  it("for a pattern", () => {
    const p = blankProcess(["request-a-database"], "  Request a database ");
    expect(p.id).toBe("request-a-database-2");
    expect(p.title).toBe("Request a database");
    expect(p.status).toBe("draft");
    expect(blankProcess([], "!!!").id).toBe("new-process");
    expect(blankProcess(["new-process"]).id).toBe("new-process-2");
  });
  it("for a standard", () => {
    const s = blankStandard([], "security", "Secure logging");
    expect(s.id).toBe("secure-logging");
    expect(s.title).toBe("Secure logging");
    expect(s.owner).toBe("security");
    expect(s.status).toBe("draft");
  });
});

describe("the guard knows where edits live", () => {
  it("staying on the editing screen loses nothing; the reader's page of the same pattern does", () => {
    const json = guardLeaving("process/demo#json", "the JSON of this pattern");
    const doc = guardLeaving("process/demo", "this pattern");
    expect(unsavedWork({ page: "edit-process", id: "demo" })).toBeNull();
    expect(unsavedWork({ page: "edit-process", id: "demo", item: "a-step" })).toBeNull();
    expect(unsavedWork({ page: "process", id: "demo", tab: "flow" })).toBe("the JSON of this pattern");
    expect(unsavedWork({ page: "edit-process", id: "other" })).not.toBeNull();
    doc();
    expect(hasUnsaved("process/demo#json")).toBe(true);
    json();
    expect(hasUnsaved("process/demo#json")).toBe(false);
  });
  it("forgets everything about something that was deleted", () => {
    guardLeaving("process/gone", "this pattern");
    guardLeaving("process/gone#json", "the JSON of this pattern");
    guardLeaving("process/gone-too", "this pattern");
    forgetUnsaved("process/gone");
    expect(hasUnsaved("process/gone")).toBe(false);
    expect(hasUnsaved("process/gone#json")).toBe(false);
    expect(unsavedWork()).toBe("this pattern"); // the other one is still there
    forgetUnsaved("process/gone-too");
    expect(unsavedWork()).toBeNull();
  });
});

describe("when the portal cannot be reached", () => {
  it("says so in plain words, and that nothing was saved only for a change", () => {
    expect(unreachableMessage("GET")).toBe("Could not reach the portal. Check your connection and try again.");
    expect(unreachableMessage("POST")).toBe("Could not reach the portal. Nothing was saved. Check your connection and try again.");
    expect(unreachableMessage("DELETE")).toContain("Nothing was saved.");
  });
  it("tells a part of the app that could not be fetched from another failure", () => {
    expect(isLoadFailure("Unable to preload CSS for http://127.0.0.1:8097/assets/requests-CK5fOcLU.css")).toBe(true);
    expect(isLoadFailure("Failed to fetch dynamically imported module: http://x/assets/a.js")).toBe(true);
    expect(isLoadFailure("Cannot read properties of undefined (reading 'id')")).toBe(false);
  });
});
