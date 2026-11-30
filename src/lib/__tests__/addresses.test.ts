import { describe, expect, it } from "vitest";
import { correctedAddress, href, parseRoute } from "../store";

// The address has its own words: the list of patterns is #/patterns, the kind is type=pattern, the
// tag (the data's "patterns") is architecture=… and #/tools/architectures. Every older address, in
// every form it may have been bookmarked, shared or stored, is read as it meant and corrected once.

const OLD_TO_NEW: [string, string][] = [
  // the list of patterns
  ["#/processes", "#/patterns"],
  ["#/processes/", "#/patterns"],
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
  it("the app writes only the new words", () => {
    expect(href({ page: "library" })).toBe("#/patterns");
    expect(href({ page: "library", pattern: ["api-first"], q: "x" })).toBe("#/patterns?q=x&architecture=api-first");
    expect(href({ page: "search", type: ["process", "standard"] })).toBe("#/search?type=pattern,standard");
    expect(href({ page: "catalog", list: "patterns", id: "api-first" })).toBe("#/tools/architectures/api-first");
    expect(href({ page: "admin", section: "lists", list: "patterns" })).toBe("#/admin/tools/architectures");
  });
  it("leaves right and unrelated addresses alone", () => {
    for (const right of ["#/", "#/patterns", "#/patterns?q=x", "#/search?q=process", "#/search?q=pattern", "#/standards?q=x", "#/p/request-gcp-project/flow", "#/p/request-gcp-project/edit",
      "#/tools/architectures", "#/admin/tools/architectures/api-first", "#/services", "#/guide"]) expect(correctedAddress(right)).toBeNull();
  });
  it("carries an address a browser kept from before (viewing as somebody else returns there) into today's words", () => {
    // ViewAsBand keeps the address to return to in sessionStorage and reads it through correctedAddress
    const kept = "#/processes?pattern=api-first&q=x";
    expect(correctedAddress(kept) ?? kept).toBe("#/patterns?q=x&architecture=api-first");
  });
});
