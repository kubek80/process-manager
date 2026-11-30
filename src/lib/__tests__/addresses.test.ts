import { afterEach, describe, expect, it, vi } from "vitest";
import { correctAddressInPlace, correctedAddress, href, pageTitle, parseRoute } from "../store";

// The address has its own words: the list of patterns is #/patterns, the kind is type=pattern, the
// tag (the data's "patterns") is architecture=… and #/tools/architectures. Every older address, in
// every form it may have been bookmarked, shared or stored, is read as it meant and corrected once.

const OLD_TO_NEW: [string, string][] = [
  // the list of patterns
  ["#/processes", "#/patterns"],
  ["#/processes/", "#/patterns"],
  ["#/processes/x", "#/patterns"],
  // the list of patterns with a slash or a tail: the same rule
  ["#/patterns/", "#/patterns"],
  ["#/patterns/anything", "#/patterns"],
  // a reader's page with a word for a tab it does not have: the tab it means, else the first
  ["#/p/request-gcp-project/checklist", "#/p/request-gcp-project/list"],
  ["#/p/request-gcp-project/map", "#/p/request-gcp-project/flow"],
  ["#/p/request-gcp-project/nonsense", "#/p/request-gcp-project/flow"],
  ["#/s/secure-logging/requirements", "#/s/secure-logging/doc"],
  ["#/s/secure-logging/whatever", "#/s/secure-logging/doc"],
  // an architecture's page: the plural is a likely slip, a slash after the id too
  ["#/architectures/event-driven", "#/architecture/event-driven"],
  ["#/architecture/event-driven/", "#/architecture/event-driven"],
  ["#/processes?q=gcp", "#/patterns?q=gcp"],
  ["#/processes?q=gcp&platform=google-cloud,github&rigour=mandatory&page=2&size=24&sort=newest", "#/patterns?q=gcp&rigour=mandatory&platform=google-cloud,github&page=2&size=24&sort=newest"],
  ["#/processes?pattern=api-first", "#/patterns?architecture=api-first"],
  // the requests narrowed to patterns
  ["#/requests?kind=process", "#/requests?kind=pattern"],
  ["#/requests?state=all&kind=process", "#/requests?state=all&kind=pattern"],
  ["#/processes?pattern=event-driven,api-first&page=3", "#/patterns?architecture=event-driven,api-first&page=3"],
  // the kind in the search
  ["#/search?q=x&type=process", "#/search?q=x&type=pattern"],
  ["#/search?type=standard,process", "#/search?type=standard,pattern"],
  ["#/search?type=process&mode=meaning&page=2", "#/search?type=pattern&page=2&mode=meaning"],
  // the tag's filter in the search and the lists
  ["#/search?pattern=api-first", "#/search?architecture=api-first"],
  ["#/search?q=x&type=process&pattern=api-first,serverless&owner=dns-team", "#/search?q=x&type=pattern&owner=dns-team&architecture=api-first,serverless"],
  ["#/standards?pattern=microservices", "#/standards?architecture=microservices"],
  ["#/standards?pattern=microservices&q=log&sort=updated", "#/standards?q=log&architecture=microservices&sort=updated"],
  // the tag's list under Tools, for readers and in Admin, and the still older addresses
  ["#/tools/patterns", "#/tools/architectures"],
  ["#/tools/patterns/api-first", "#/tools/architectures/api-first"],
  ["#/teams/patterns/api-first", "#/tools/architectures/api-first"],
  ["#/admin/tools/patterns", "#/admin/tools/architectures"],
  ["#/admin/tools/patterns/event-driven", "#/admin/tools/architectures/event-driven"],
  ["#/admin/teams/patterns/event-driven", "#/admin/tools/architectures/event-driven"],
  ["#/catalog/patterns", "#/tools/architectures"],
  ["#/catalog/patterns/event-driven", "#/tools/architectures/event-driven"],
  ["#/admin/lists/patterns", "#/admin/tools/architectures"],
  ["#/admin/lists/patterns/event-driven", "#/admin/tools/architectures/event-driven"],
  ["#/admin/services/patterns/event-driven", "#/admin/tools/architectures/event-driven"],
];

describe("the older addresses", () => {
  it.each(OLD_TO_NEW)("%s is read as it meant and corrected to %s", (old, now) => {
    expect(correctedAddress(old)).toBe(now);
    expect(parseRoute(now)).toEqual(parseRoute(old));
    // a corrected address is never corrected again
    expect(correctedAddress(now)).toBeNull();
  });
  it("never read with the new meaning: pattern= is always the tag, type=pattern always the kind, #/patterns the list of documents", () => {
    expect(parseRoute("#/search?pattern=api-first")).toEqual({ page: "search", pattern: ["api-first"] });
    expect(parseRoute("#/search?type=pattern")).toEqual({ page: "search", type: ["process"] });
    expect(parseRoute("#/search?type=pattern&pattern=serverless")).toEqual({ page: "search", type: ["process"], pattern: ["serverless"] });
    expect(parseRoute("#/patterns")).toEqual({ page: "library" });
    expect(parseRoute("#/tools/patterns")).toEqual({ page: "catalog", place: "tools", list: "patterns" });
    // the new and the older key of one filter add up, each value once
    expect(parseRoute("#/search?architecture=a&pattern=b,a")).toEqual({ page: "search", pattern: ["a", "b"] });
    // an unknown kind is dropped, in either word
    expect(parseRoute("#/search?type=widget,pattern")).toEqual({ page: "search", type: ["process"] });
  });
  it("names the skill shown in Admin › Skills, so that it can be linked", () => {
    expect(parseRoute("#/admin/skills/process-request-gcp-project")).toEqual({ page: "admin", section: "skills", id: "process-request-gcp-project" });
    expect(href({ page: "admin", section: "skills", id: "review-secure-logging" })).toBe("#/admin/skills/review-secure-logging");
    expect(href({ page: "admin", section: "skills" })).toBe("#/admin/skills");
  });
  it("reads an architecture's page, and names it in the tab", () => {
    expect(parseRoute("#/architecture/event-driven")).toEqual({ page: "architecture", id: "event-driven" });
    expect(href({ page: "architecture", id: "api-first" })).toBe("#/architecture/api-first");
    expect(correctedAddress("#/architecture/api-first")).toBeNull();
    expect(pageTitle({ page: "architecture", id: "x" }, { group: "Event-driven" }, "Pattern Catalog")).toBe("Event-driven · Pattern Catalog");
    expect(pageTitle({ page: "architecture", id: "x" }, {}, "Pattern Catalog")).toBe("Architecture not found · Pattern Catalog");
  });
  it("the app writes only the new words", () => {
    expect(href({ page: "library" })).toBe("#/patterns");
    expect(href({ page: "library", pattern: ["api-first"], q: "x" })).toBe("#/patterns?q=x&architecture=api-first");
    expect(href({ page: "search", type: ["process", "standard"] })).toBe("#/search?type=pattern,standard");
    expect(href({ page: "catalog", list: "patterns", id: "api-first" })).toBe("#/tools/architectures/api-first");
    expect(href({ page: "admin", section: "lists", list: "patterns" })).toBe("#/admin/tools/architectures");
  });
  it("leaves right and unrelated addresses alone", () => {
    for (const right of ["#/", "#/patterns", "#/patterns?q=x", "#/search?q=process", "#/search?q=pattern", "#/standards?q=x", "#/p/request-gcp-project/flow", "#/p/request-gcp-project/edit",
      "#/tools/architectures", "#/admin/tools/architectures/api-first", "#/services", "#/guide",
      "#/p/request-gcp-project/list/raise-request", "#/p/request-gcp-project/edit/raise-request", "#/s/secure-logging/doc/SEC-LOG-01", "#/s/secure-logging/edit", "#/p/x/json"]) expect(correctedAddress(right)).toBeNull();
  });
  it("carries an address a browser kept from before (viewing as somebody else returns there) into today's words", () => {
    // ViewAsBand keeps the address to return to in sessionStorage and reads it through correctedAddress
    const kept = "#/processes?pattern=api-first&q=x";
    expect(correctedAddress(kept) ?? kept).toBe("#/patterns?q=x&architecture=api-first");
  });
});

describe("correcting the address in place", () => {
  /** A browser's address bar and history, enough for the app's move in place. */
  function browser(start: string) {
    const replaced: string[] = [];
    const location = { hash: start };
    vi.stubGlobal("location", location);
    vi.stubGlobal("history", { state: null, replaceState: (_s: unknown, _t: string, hash: string) => { replaced.push(hash); location.hash = hash; } });
    vi.stubGlobal("HashChangeEvent", class { constructor(public type: string) {} });
    vi.stubGlobal("window", { dispatchEvent: () => true });
    return { location, replaced };
  }
  afterEach(() => { vi.unstubAllGlobals(); });

  it("works from the address shown now, not from a route read before: a quick second move is never undone", () => {
    const b = browser("#/processes");
    const before = parseRoute(b.location.hash); // what the page had read when the correction was due
    // the person (or a link) moves on before the correction runs
    b.location.hash = "#/processes?category=cloud";
    correctAddressInPlace();
    expect(b.location.hash).toBe("#/patterns?category=cloud");
    // what correcting from the route read before would have written: the filter lost
    expect(href(before)).toBe("#/patterns");
    expect(b.replaced).toEqual(["#/patterns?category=cloud"]);
  });

  it("does nothing to an address that is right, and replaces, never adds, a step of the history", () => {
    const b = browser("#/patterns?architecture=api-first");
    correctAddressInPlace();
    expect(b.replaced).toEqual([]);
    b.location.hash = "#/tools/patterns/event-driven";
    correctAddressInPlace();
    expect(b.replaced).toEqual(["#/tools/architectures/event-driven"]);
    correctAddressInPlace(); // corrected once: the second call finds nothing to do
    expect(b.replaced).toHaveLength(1);
  });
});
