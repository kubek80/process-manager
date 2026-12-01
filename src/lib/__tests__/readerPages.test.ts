import { describe, expect, it } from "vitest";
import { arrivalTab, printedLine } from "../media";
import { skillPurpose } from "../../components/SkillPanel";
import { splitFrontMatter } from "../markdown";

describe("the tab a pattern opens on", () => {
  it("opens the checklist on a phone when the map would be shown without a step", () => {
    expect(arrivalTab("flow", undefined, true)).toBe("list");
  });
  it("stays on the map when a step on it is named, or on a larger screen", () => {
    expect(arrivalTab("flow", "s3", true)).toBeNull();
    expect(arrivalTab("flow", undefined, false)).toBeNull();
  });
  it("leaves every other tab alone", () => {
    for (const t of ["list", "feedback", "skills"]) expect(arrivalTab(t, undefined, true)).toBeNull();
  });
});

describe("the last line of a printed page", () => {
  it("says which one, which version, when its content changed, and when and from where it was printed", () => {
    const line = printedLine({ title: "Request a GCP project", version: 3, changed: "2026-11-13", printedAt: "2026-11-20", address: "https://pm.example.com/#/p/request-gcp-project" });
    expect(line).toBe("Request a GCP project · Version 3 · content changed 2026-11-13 · printed 2026-11-20 from https://pm.example.com/#/p/request-gcp-project");
  });
  it("for a standard also when it was first published and last reviewed", () => {
    expect(printedLine({ title: "Secure logging", version: 3, published: "2026-10-01", changed: "2026-11-13", reviewed: "2026-11-15", printedAt: "2026-11-20" }))
      .toBe("Secure logging · Version 3 · first published 2026-10-01 · content changed 2026-11-13 · last reviewed 2026-11-15 · printed 2026-11-20");
  });
  it("leaves out what is not known", () => {
    expect(printedLine({ title: "", printedAt: "2026-11-20" })).toBe("(no name yet) · printed 2026-11-20");
  });
});

describe("the front matter of a skill", () => {
  const file = "---\nname: process-request-gcp-project\ndescription: \"Follow the pattern\"\n---\n\n# Pattern: Request a GCP project\n\nText.\n";
  it("is read apart from the text (Copy, Download and Source keep the whole file)", () => {
    expect(splitFrontMatter(file).body).toBe("# Pattern: Request a GCP project\n\nText.\n");
  });
  it("keeps a text without front matter as it is, also with a rule further down", () => {
    expect(splitFrontMatter("# Title\n\n---\n\nMore").body).toBe("# Title\n\n---\n\nMore");
  });
  it("understands Windows line ends", () => {
    expect(splitFrontMatter("---\r\nname: x\r\n---\r\n# T").body).toBe("# T");
  });
  it("says in a sentence what each kind of file is for", () => {
    expect(skillPurpose("skill", "process")).toMatch(/AI coding assistant/);
    expect(skillPurpose("review-agent", "standard")).toMatch(/pull request/);
  });
});
