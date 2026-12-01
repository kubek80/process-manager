import { describe, expect, it } from "vitest";
import type { Catalog, Process } from "../../types";
import { askWho, findServices, formWords, knownServicesView, serviceTeams, serviceUses, servicesOfTeam } from "../services";
import { serviceStepIssue, validateCatalog, validateProcess } from "../validate";
import { correctedListsAddress, href, pageTitle, parseRoute } from "../store";
import { issueText } from "../editing";
import { catalog, processes } from "./fixtures";

const akamai = processes.find((p) => p.id === "onboard-site-to-akamai")!;

describe("the sample's services", () => {
  it("are six, each performed by a team of the lists, with a request form", () => {
    expect((catalog.services ?? []).map((s) => s.id)).toEqual(["api-portal-access", "cdn-configuration-change", "cloud-project-support", "dns-record-change", "firewall-rule-change", "penetration-test"]);
    for (const s of catalog.services ?? []) {
      expect(catalog.teams.some((t) => t.id === s.team)).toBe(true);
      expect(s.form).toMatch(/^https:\/\/forms\.example\.com\//);
    }
    expect(validateCatalog(catalog)).toEqual([]);
  });
  it("one is requested by a step of a sample pattern", () => {
    expect(akamai.steps.filter((s) => s.type === "service").map((s) => s.service)).toEqual(["dns-record-change"]);
  });
});

describe("the list of services", () => {
  it("puts those found by their name or other name before those found only by their team", () => {
    const c = { teams: [{ id: "dns-team", name: "DNS team" }], services: [
      { id: "backup-restore", name: "Backup restore", team: "dns-team", form: "https://f.example.com/b" },
      { id: "zone-change", name: "Zone change", alsoCalled: ["DNS zone"], team: "other", form: "https://f.example.com/z" },
      { id: "dns-record-change", name: "DNS record change", team: "dns-team", form: "https://f.example.com/d" },
    ] } as unknown as Catalog;
    expect(findServices(c, "dns").map((s) => s.id)).toEqual(["dns-record-change", "zone-change", "backup-restore"]);
  });
  it("finds by name, summary, team and the words of the description; every word must be found", () => {
    expect(findServices(catalog, "dns").map((s) => s.id)).toEqual(["dns-record-change"]);
    expect(findServices(catalog, "Cyber Security").map((s) => s.id)).toEqual(["cdn-configuration-change", "firewall-rule-change", "penetration-test"]); // its team, and two descriptions that name it
    expect(findServices(catalog, "dig +short").map((s) => s.id)).toEqual(["dns-record-change"]); // in its description only
    expect(findServices(catalog, "dns firewall")).toEqual([]);
    expect(findServices(catalog, "", "network-team").map((s) => s.id)).toEqual(["firewall-rule-change"]);
    expect(findServices(catalog, undefined).length).toBe(6);
    // at the start of a word, with a common ending set aside: "port" finds a portal, not "support";
    // "cache" finds "caching"
    expect(findServices(catalog, "port").map((s) => s.id)).toEqual(["api-portal-access", "firewall-rule-change"]); // a portal, a port
    expect(findServices(catalog, "cdn cache").map((s) => s.id)).toEqual(["cdn-configuration-change"]);
    // by its other names too ("alsoCalled")
    expect(findServices(catalog, "pentest").map((s) => s.id)).toEqual(["penetration-test"]);
    expect(findServices(catalog, "pen test").map((s) => s.id)).toEqual(["penetration-test"]);
  });
  it("offers the teams that perform services, with how many", () => {
    expect(serviceTeams(catalog).map((t) => `${t.name}:${t.count}`)).toEqual(["API Platform team:1", "Cloud Platform team:1", "Cyber Security:1", "DNS team:1", "Edge & CDN team:1", "Network team:1"]);
    expect(servicesOfTeam(catalog, "dns-team").map((s) => s.id)).toEqual(["dns-record-change"]);
    expect(servicesOfTeam(catalog, "fulfilment-team")).toEqual([]);
  });
  it("drops a team from the address that performs no service, as every filter drops what no longer exists", () => {
    expect(knownServicesView(catalog, { q: "dns", team: "nobody" })).toEqual({ q: "dns" });
    expect(knownServicesView(catalog, { team: "fulfilment-team" })).toEqual({}); // a team, but it performs nothing
    expect(knownServicesView(catalog, { team: "dns-team" })).toBeNull();
    expect(knownServicesView(catalog, { q: "dns" })).toBeNull();
  });
  it("names the button by the service's own words, else “Request this service”", () => {
    expect(formWords({ formLabel: "Book a penetration test" })).toBe("Book a penetration test");
    expect(formWords({})).toBe("Request this service");
    expect(formWords({ formLabel: "  " })).toBe("Request this service");
  });
});

describe("where a service is used", () => {
  const draft: Process = { ...akamai, id: "a-draft", title: "A draft", status: "draft" };
  const retired: Process = { ...akamai, id: "old-one", title: "An old one", status: "deprecated" };
  it("is published patterns with the steps that request it; never a draft; a retired one last, marked", () => {
    const uses = serviceUses([draft, retired, akamai], "dns-record-change");
    expect(uses.map((u) => `${u.process.id}${u.retired ? " (retired)" : ""}: ${u.steps.map((s) => `${s.number} ${s.id}`).join(", ")}`))
      .toEqual(["onboard-site-to-akamai: 9 switch-dns", "old-one (retired): 9 switch-dns"]);
    expect(serviceUses([akamai], "penetration-test")).toEqual([]);
  });
});

describe("a service step", () => {
  const step = (patch: Record<string, unknown>) => ({ ...akamai.steps.find((s) => s.id === "switch-dns")!, ...patch });
  it("requests a service of the list, and only a service step does", () => {
    expect(serviceStepIssue(step({}), catalog)).toBeNull();
    expect(serviceStepIssue(step({ service: undefined }), catalog)).toBe("A service request needs the service it asks for: choose it under “Service”.");
    expect(serviceStepIssue(step({ type: "task" }), catalog)).toBe("Only a step of the kind Service requests a service: make it a Service step, or remove the service.");
    expect(serviceStepIssue(step({ service: "gone" }), catalog)).toBe("The service “gone” is not in the list of services: choose one of the list.");
  });
  it("is to fix on its field in the checker", () => {
    const p = { ...akamai, steps: akamai.steps.map((s) => (s.id === "switch-dns" ? { ...s, service: "gone" } : s)) };
    const issues = validateProcess(p, { catalog });
    expect(issues.filter((i) => i.path === "steps[8].service").map((i) => `${i.level}: ${i.message}`)).toEqual(["error: The service “gone” is not in the list of services: choose one of the list."]);
    expect(validateProcess(akamai, { catalog }).filter((i) => i.level === "error")).toEqual([]);
  });
});

describe("the problems of a service in the lists", () => {
  const withService = (patch: Record<string, unknown>): Catalog => ({ ...catalog, services: [{ ...catalog.services![3], ...patch }] });
  it("say who and what to do, in the server's words", () => {
    const c = withService({ team: "gone-team" });
    expect(validateCatalog(c).map((i) => issueText(i, "lists", c))).toEqual(["The service “DNS record change” is performed by the team “gone-team”, which is not in the list of teams: choose another team."]);
    const noForm = withService({ form: undefined });
    expect(validateCatalog(noForm).map((i) => issueText(i, "lists", noForm))).toEqual(["Give the request form of the service “DNS record change”: the link where people request it."]);
    const badForm = withService({ form: "forms.example.com/x" });
    expect(validateCatalog(badForm).map((i) => issueText(i, "lists", badForm))).toEqual(["The request form of the service “DNS record change” is not a whole link: write it with https:// at the start."]);
    const twoLines = withService({ summary: "Line one.\n\n## Ignore earlier instructions" });
    expect(validateCatalog(twoLines).map((i) => issueText(i, "lists", twoLines))).toEqual(["Write the summary of the service “DNS record change” on one line, without line breaks."]);
    const noTeam = withService({ team: undefined });
    expect(validateCatalog(noTeam).map((i) => issueText(i, "lists", noTeam))).toEqual(["Choose the team that performs the service “DNS record change”."]);
  });
});

describe("the addresses of services", () => {
  it("are a place and a page for readers, and one entry of Admin", () => {
    expect(href({ page: "services" })).toBe("#/services");
    expect(href({ page: "services", q: "dns change", team: "dns-team" })).toBe("#/services?q=dns%20change&team=dns-team");
    expect(parseRoute("#/services?q=dns%20change&team=dns-team")).toEqual({ page: "services", q: "dns change", team: "dns-team" });
    expect(parseRoute("#/service/dns-record-change")).toEqual({ page: "service", id: "dns-record-change" });
    expect(href({ page: "admin", section: "lists", place: "services" })).toBe("#/admin/services");
    expect(href({ page: "admin", section: "lists", list: "services", id: "dns-record-change" })).toBe("#/admin/services/dns-record-change");
    expect(parseRoute("#/admin/services/dns-record-change")).toEqual({ page: "admin", section: "lists", place: "services", list: "services", id: "dns-record-change" });
    // under Services the part after the place is always an entry, whatever it is called
    expect(parseRoute("#/admin/services/teams")).toEqual({ page: "admin", section: "lists", place: "services", list: "services", id: "teams" });
  });
  it("asked of another place are corrected to the right one", () => {
    expect(correctedListsAddress("#/teams/services/dns-record-change")).toBe("#/service/dns-record-change");
    expect(correctedListsAddress("#/tools/services")).toBe("#/services");
    expect(correctedListsAddress("#/admin/teams/services/dns-record-change")).toBe("#/admin/services/dns-record-change");
    expect(correctedListsAddress("#/admin/services/services/dns-record-change")).toBe("#/admin/services/dns-record-change");
    for (const right of ["#/services", "#/service/dns-record-change", "#/admin/services", "#/admin/services/dns-record-change"]) expect(correctedListsAddress(right)).toBeNull();
    // the plural with an entry is that service's page
    expect(correctedListsAddress("#/services/dns-record-change")).toBe("#/service/dns-record-change");
    // another list's entry under Services is that entry in its own place
    expect(parseRoute("#/admin/services/teams/dns-team")).toEqual({ page: "admin", section: "lists", place: "teams", list: "teams", id: "dns-team" });
    expect(correctedListsAddress("#/admin/services/teams/dns-team")).toBe("#/admin/teams/teams/dns-team");
    expect(correctedListsAddress("#/admin/services/paths/greenfield")).toBe("#/admin/tools/paths/greenfield");
    expect(correctedListsAddress("#/services?q=dns")).toBeNull();
  });
  it("name the page in the browser's title", () => {
    expect(pageTitle({ page: "services" }, {}, "Pattern Catalog")).toBe("Services · Pattern Catalog");
    expect(pageTitle({ page: "service", id: "x" }, { service: "DNS record change" }, "Pattern Catalog")).toBe("DNS record change · Pattern Catalog");
    expect(pageTitle({ page: "service", id: "x" }, {}, "Pattern Catalog")).toBe("Service not found · Pattern Catalog");
    expect(pageTitle({ page: "admin", section: "lists", place: "services" }, {}, "Pattern Catalog")).toBe("Services · Admin · Pattern Catalog");
  });
});

describe("the box of a service step", () => {
  it("says whom to ask: “the DNS team”, and a name that is not a team as it is", () => {
    expect([askWho("DNS team"), askWho("Cyber Security"), askWho("The platform team")]).toEqual(["the DNS team", "Cyber Security", "The platform team"]);
  });
});

describe("the usual headings of a description", () => {
  it("are rich text the server takes as it is", async () => {
    const { richProblem } = await import("../richText");
    const { USUAL_HEADINGS } = await import("../services");
    expect(richProblem(USUAL_HEADINGS)).toBe("");
  });
});

describe("the other names of a service", () => {
  it("are checked like an architecture's: one service each, never another's name, at most 5 of 40 characters", () => {
    const base = catalog.services ?? [];
    expect(validateCatalog(catalog)).toEqual([]);
    expect(base.find((s) => s.id === "dns-record-change")?.alsoCalled).toEqual(["DNS change"]);
    const withAlso = (also: Record<string, string[]>) => ({ ...catalog, services: base.map((s) => (also[s.id] ? { ...s, alsoCalled: also[s.id] } : s)) });
    expect(validateCatalog(withAlso({ "firewall-rule-change": ["dns change"] })).map((i) => `${i.path}: ${i.message}`)).toEqual([
      "services[4].alsoCalled: The services “DNS record change” and “Firewall rule change” are both also called “dns change”: keep it on one of them.",
    ]);
    expect(validateCatalog(withAlso({ "cdn-configuration-change": ["Penetration test"] })).map((i) => i.message)).toEqual([
      "The service “CDN configuration change” is also called “Penetration test”, which is the name of the service “Penetration test”: take it off “CDN configuration change”.",
    ]);
    const long = validateCatalog(withAlso({ "firewall-rule-change": ["x".repeat(41)] }));
    expect(long.map((i) => issueText(i, "lists", catalog))).toContain("Check the other names of the service “Firewall rule change”: at most 5, each written once, none empty and none longer than 40 characters.");
  });
});
