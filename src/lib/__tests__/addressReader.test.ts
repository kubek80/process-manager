import { describe, expect, it } from "vitest";
import { canonicalHash, correctedAddress, href, pageTitle, parseRoute, readerPageOf, type Route } from "../store";

// One rule for every address the app reads: ids and words without regard to capitals and
// percent-encoding, a trailing slash is nothing, a query only where the address takes one, an
// address that names nothing the app can read is a page that says so. Each wrong form is
// corrected in place, once (the corrected address is never corrected again).

const cases: [string, string, Route][] = [
  // [opened, the address it is corrected to, what it opens]
  ["#/service/DNS-record-change", "#/service/dns-record-change", { page: "service", id: "dns-record-change" }],
  ["#/service/dns%2Drecord-change", "#/service/dns-record-change", { page: "service", id: "dns-record-change" }],
  ["#/services/", "#/services", { page: "services" }],
  ["#/Services", "#/services", { page: "services" }],
  ["#/STANDARDS", "#/standards", { page: "standards" }],
  ["#/s/Secure-Logging", "#/s/secure-logging", { page: "standard", id: "secure-logging", tab: "doc" }],
  ["#/s/secure-logging/doc/sec-log-02", "#/s/secure-logging/doc/SEC-LOG-02", { page: "standard", id: "secure-logging", tab: "doc", item: "SEC-LOG-02" }],
  ["#/s/secure-logging/requirements/SEC-LOG-02", "#/s/secure-logging/doc/SEC-LOG-02", { page: "standard", id: "secure-logging", tab: "doc", item: "SEC-LOG-02" }],
  ["#/p/request-gcp-project/checklist/raise-request", "#/p/request-gcp-project/list/raise-request", { page: "process", id: "request-gcp-project", tab: "list", item: "raise-request" }],
  ["#/architecture/API-first", "#/architecture/api-first", { page: "architecture", id: "api-first" }],
  ["#/architecture/api%2Dfirst", "#/architecture/api-first", { page: "architecture", id: "api-first" }],
  ["#/architecture/api-first?x=1", "#/architecture/api-first", { page: "architecture", id: "api-first" }],
  ["#/team/Cloud-Platform-Team/", "#/team/cloud-platform-team", { page: "group", kind: "team", id: "cloud-platform-team" }],
  ["#/admin/services?q=dns", "#/admin/services", { page: "admin", section: "lists", place: "services" }],
  ["#/admin/services/Penetration-Test", "#/admin/services/penetration-test", { page: "admin", section: "lists", place: "services", list: "services", id: "penetration-test" }],
  ["#/admin/skills/PROCESS-request-gcp-project", "#/admin/skills/process-request-gcp-project", { page: "admin", section: "skills", id: "process-request-gcp-project" }],
  ["#/admin/tools/architectures/Nope", "#/admin/tools/architectures/nope", { page: "admin", section: "lists", place: "tools", list: "patterns", id: "nope" }],
  ["#/guide?x", "#/guide", { page: "guide" }],
  ["#/?q=x", "#/", { page: "home" }],
];

describe("the one reader of addresses", () => {
  for (const [opened, right, route] of cases) {
    it(`reads ${opened}`, () => {
      expect(parseRoute(opened)).toEqual(route);
      expect(correctedAddress(opened)).toBe(right);
      // corrected once: the right address is never corrected again, and it opens the same
      expect(correctedAddress(right)).toBeNull();
      expect(parseRoute(right)).toEqual(route);
    });
  }
  it("keeps a query where the address takes one", () => {
    expect(parseRoute("#/admin/skills/process-x?q=azure&kind=review-agent")).toEqual({ page: "admin", section: "skills", id: "process-x", q: "azure", skillKind: "review-agent" });
    expect(parseRoute("#/tools/architectures/serverless?q=cdn")).toEqual({ page: "catalog", place: "tools", list: "patterns", id: "serverless", q: "cdn" });
    expect(parseRoute("#/tools/architectures?q=event")).toEqual({ page: "catalog", place: "tools", list: "patterns", q: "event" });
    expect(parseRoute("#/services?page=2&size=12")).toEqual({ page: "services", at: 2, size: 12 });
    expect(parseRoute("#/admin/skills?sort=updated")).toEqual({ page: "admin", section: "skills", skillSort: "updated" });
    expect(href(parseRoute("#/admin/skills/process-x?kind=skill&sort=updated"))).toBe("#/admin/skills/process-x?kind=skill&sort=updated");
    for (const h of ["#/admin/skills/process-x?q=azure&kind=review-agent", "#/tools/architectures?q=event", "#/services?page=2&size=12", "#/standards?q=logging&page=2&size=12&sort=newest"]) {
      expect(correctedAddress(h), h).toBeNull();
      expect(href(parseRoute(h)), h).toBe(h);
    }
  });
  it("an address the app cannot read at all is a page that says so, never Home under a wrong address", () => {
    for (const h of ["#/nonsense", "#/service/dns_record", "#/teams/teams/x/y/z", "#/p", "#/platform"]) {
      const r = parseRoute(h);
      expect(r.page, h).toBe("nowhere");
      expect(pageTitle(r, {}, "Portal"), h).toBe("Address not found · Portal");
    }
    expect(parseRoute("")).toEqual({ page: "home" });
    expect(parseRoute("#/")).toEqual({ page: "home" });
    expect(parseRoute("#main")).toEqual({ page: "home" });
  });
  it("the code map's addresses name files and are taken as written", () => {
    expect(canonicalHash("#/admin/code/tables/file/src/App.tsx?at=x")).toBe("#/admin/code/tables/file/src/App.tsx?at=x");
    expect(correctedAddress("#/admin/code/tables/file/src/App.tsx")).toBeNull();
  });
  it("the Skills tab names its file and version, one way only", () => {
    expect(parseRoute("#/s/secure-logging/skills/review/v2")).toEqual({ page: "standard", id: "secure-logging", tab: "skills", file: "review", version: 2 });
    expect(parseRoute("#/p/request-gcp-project/skills/v3")).toEqual({ page: "process", id: "request-gcp-project", tab: "skills", version: 3 });
    expect(correctedAddress("#/s/secure-logging/skills/skill")).toBe("#/s/secure-logging/skills");
    expect(correctedAddress("#/s/secure-logging/skills/Review/V2")).toBe("#/s/secure-logging/skills/review/v2");
    expect(correctedAddress("#/p/request-gcp-project/skills/review")).toBe("#/p/request-gcp-project/skills");
    expect(correctedAddress("#/s/secure-logging/skills/review/v2")).toBeNull();
  });
  it("a reader sent to an entry in Admin is taken to its own page", () => {
    expect(readerPageOf("services", "dns-record-change")).toEqual({ page: "service", id: "dns-record-change" });
    expect(readerPageOf("patterns", "api-first")).toEqual({ page: "architecture", id: "api-first" });
    expect(readerPageOf("teams", "dns-team")).toEqual({ page: "group", kind: "team", id: "dns-team" });
    expect(readerPageOf("platforms", "google-cloud")).toEqual({ page: "group", kind: "platform", id: "google-cloud" });
    expect(readerPageOf("tribes", "cloud")).toEqual({ page: "tribe", id: "cloud" });
    expect(readerPageOf("tools", "github")).toEqual({ page: "catalog", place: "tools", list: "tools", id: "github" });
  });
});

describe("what the browser tab says", () => {
  const app = "Portal";
  it("names the view first: a tab, an entry, a search", () => {
    expect(pageTitle({ page: "standard", id: "s", tab: "skills" }, { standard: "Secure logging" }, app)).toBe("Skills · Secure logging · Portal");
    expect(pageTitle({ page: "standard", id: "s", tab: "skills", file: "review" }, { standard: "Secure logging" }, app)).toBe("Review agent · Secure logging · Portal");
    expect(pageTitle({ page: "standard", id: "s", tab: "doc" }, { standard: "Secure logging" }, app)).toBe("Secure logging · Portal");
    expect(pageTitle({ page: "standard", id: "s", tab: "feedback" }, { standard: "Secure logging" }, app)).toBe("Feedback · Secure logging · Portal");
    expect(pageTitle({ page: "process", id: "p", tab: "list" }, { process: "Request a GCP project" }, app)).toBe("Checklist · Request a GCP project · Portal");
    expect(pageTitle({ page: "process", id: "p", tab: "flow" }, { process: "Request a GCP project" }, app)).toBe("Request a GCP project · Portal");
    expect(pageTitle({ page: "catalog", place: "tools", list: "patterns", id: "api-first" }, { entry: "API-first" }, app)).toBe("API-first · Tools · Portal");
    expect(pageTitle({ page: "catalog", place: "tools", list: "patterns", q: "event" }, {}, app)).toBe("“event” · Tools · Portal");
    expect(pageTitle({ page: "admin", section: "lists", place: "services", list: "services", id: "f" }, { entry: "Firewall rule change" }, app)).toBe("Firewall rule change · Services · Admin · Portal");
    expect(pageTitle({ page: "admin", section: "skills", id: "process-x" }, { entry: "Request a GCP project" }, app)).toBe("Request a GCP project · Skills · Admin · Portal");
    expect(pageTitle({ page: "services", q: "dns" }, {}, app)).toBe("“dns” · Services · Portal");
    expect(pageTitle({ page: "standards", q: "logging" }, {}, app)).toBe("“logging” · Standards · Portal");
    expect(pageTitle({ page: "library" }, {}, app)).toBe("Patterns · Portal");
  });
  it("tells nobody who cannot edit that they are editing; a no-access page is titled so", () => {
    expect(pageTitle({ page: "edit-standard", id: "s" }, { standard: "Secure logging", canEdit: false }, app)).toBe("Secure logging · Portal");
    expect(pageTitle({ page: "edit-standard", id: "s" }, { standard: "Secure logging", canEdit: true }, app)).toBe("Editing Secure logging · Portal");
    expect(pageTitle({ page: "admin", section: "skills" }, { noAccess: true }, app)).toBe("Admin · no access · Portal");
  });
});
