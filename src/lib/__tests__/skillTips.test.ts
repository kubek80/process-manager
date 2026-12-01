import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type { Process, Standard } from "../../types";
import { groupTips, patternTips, standardTips, TIP_GROUPS_SHOWN, workbenchLabel } from "../skillTips";

// The tips of the skill workbench stand each on a line the generator writes only when the field
// is there (server/internal/skills/generate.go); they are worked out from the document alone.

const root = path.resolve(__dirname, "../../..");
const read = <T>(f: string): T => JSON.parse(fs.readFileSync(path.join(root, f), "utf8")) as T;
const gcp = read<Process>("processes/request-gcp-project.json");
const logging = read<Standard>("standards/secure-logging.json");
const generator = fs.readFileSync(path.join(root, "server/internal/skills/generate.go"), "utf8");

describe("the tips for a pattern", () => {
  it("name what the sample lacks, each going to its field", () => {
    const tips = patternTips(gcp);
    expect(tips.map((t) => t.path)).toEqual([
      "prerequisites[0].processId", "prerequisites[1].processId", "prerequisites[2].processId",
      "steps[5].url", "steps[5].outcome", "steps[9].outcome",
    ]);
    expect(tips[0]).toMatchObject({ where: "Prerequisite 1 “Application registered in the CMDB”", group: "pre" });
    expect(tips[3].where).toBe(`Step 6 “${gcp.steps[5].title}”`);
  });
  it("say when a pattern is short of words, of a lead time or of exact actions", () => {
    const thin: Process = { ...gcp, summary: "Get one.", estimatedDuration: undefined, prerequisites: [],
      steps: [{ id: "a", title: "", actor: "me", type: "task", next: [] }] };
    const tips = patternTips(thin);
    expect(tips.map((t) => t.key)).toEqual(["summary", "lead", "ins:a", "out:a"]);
    expect(tips.find((t) => t.key === "ins:a")?.where).toBe("Step 1 (no name yet)");
    // a step that says its duration is enough for the lead time
    expect(patternTips({ ...thin, steps: [{ ...thin.steps[0], duration: "1 day" }] }).map((t) => t.key)).not.toContain("lead");
  });
  it("ask nothing of a decision or a wait, nor of what the screen cannot change (another pattern's skill)", () => {
    const steps: Process["steps"] = [
      { id: "d", title: "Everything works?", actor: "me", type: "decision", tool: "gcp-console", next: [{ to: "w", label: "Yes" }, { to: "w", label: "No" }] },
      { id: "w", title: "Wait for the approval", actor: "me", type: "wait", next: [{ to: "s" }] },
      { id: "s", title: "Raise it", actor: "me", type: "subprocess", subProcessId: "a-draft-nobody-sees", instructions: ["x"], outcome: "y", next: [] },
    ];
    expect(patternTips({ ...gcp, prerequisites: [], steps })).toEqual([]);
  });
  it("count a link as enough for a prerequisite", () => {
    expect(patternTips({ ...gcp, prerequisites: [{ title: "Approved cost centre", url: "https://finance.example.com/cost-centres" }] }).map((t) => t.key)).not.toContain("pre:0");
  });
});

describe("the tips for a standard", () => {
  it("name what the sample lacks, for the skill and for the review agent", () => {
    expect(standardTips(logging).map((t) => t.key)).toEqual([
      "files:SEC-LOG-01", "files:SEC-LOG-02",
      "ex:SEC-LOG-03", "files:SEC-LOG-03",
      "why:SEC-LOG-04", "ex:SEC-LOG-04", "look:SEC-LOG-04",
      "ex:SEC-LOG-05",
    ]);
    expect(standardTips(logging)[0]).toMatchObject({ path: "requirements[0].review.paths", where: `SEC-LOG-01 “${logging.requirements[0].title}”` });
  });
  it("say when a standard has no scope, a short summary, or a requirement with no steps to comply", () => {
    const thin: Standard = { ...logging, summary: "Logs.", scope: "", exceptionProcessId: "x",
      requirements: [{ ...logging.requirements[0], guidance: [] }] };
    expect(standardTips(thin).map((t) => t.key)).toEqual(["summary", "scope", "how:SEC-LOG-01", "files:SEC-LOG-01"]);
  });
});

describe("the tips shown", () => {
  it("are grouped by what is missing: the sentence once, the places it applies to under it, in the order that helps most", () => {
    const groups = groupTips(patternTips(gcp));
    // the result of a step tells the assistant more than a link or what to do about a prerequisite
    expect(groups.map((g) => g.group)).toEqual(["out", "url", "pre"]);
    expect(groups[0].tips.map((t) => t.where)).toEqual([`Step 6 “${gcp.steps[5].title}”`, `Step 10 “${gcp.steps[9].title}”`]);
    expect(groups[2].tips).toHaveLength(3);
    // the sentence is said once, so no place repeats it
    for (const g of groups) expect(new Set(g.tips.map((t) => t.text))).toEqual(new Set([g.text]));
  });
  it("put the review agent's last, for a heading of their own; the files tip is worded as optional", () => {
    const groups = groupTips(standardTips(logging));
    expect(groups.map((g) => [g.group, g.agent])).toEqual([["why", false], ["ex", false], ["look", true], ["files", true]]);
    const files = groups.find((g) => g.group === "files")!;
    // as the field's hint ("Leave empty for all files"): empty suits most rules
    expect(files.text).toMatch(/^If one of these is about some files only/);
    expect(files.text).toContain("which suits most rules");
    expect(files.tips.map((t) => t.key)).toEqual(["files:SEC-LOG-01", "files:SEC-LOG-02", "files:SEC-LOG-03"]);
  });
  it("ask for files only of a requirement with signs of a violation", () => {
    for (const t of standardTips(logging).filter((t) => t.group === "files")) {
      const r = logging.requirements.find((r) => t.key === `files:${r.id}`)!;
      expect(r.review?.lookFor?.length).toBeGreaterThan(0);
    }
  });
  it("open about three groups, so that the skill starts on the first screen", () => {
    expect(TIP_GROUPS_SHOWN).toBe(3);
  });
});

describe("the tips", () => {
  it("each stand on a line the generator writes only when the field is there", () => {
    for (const line of ["- Typical lead time:", "If missing: follow the pattern", "fmt.Fprintf(&b, \" <%s>\", q.URL)", "- Result:", "\"in \"+Line(docs.Name(c.Lists.Tools",
      "%s: <%s>", "- Scope:", "Why: %s", "How to comply:", "Suggest as the fix:", "codeBlocks(&b, \"Good\"",
      "Not checked in this review", "Files: %s", "if s.Actor == \"me\""]) expect(generator).toContain(line);
  });
  it("are counted on the switch", () => {
    expect([workbenchLabel(0), workbenchLabel(1), workbenchLabel(3)]).toEqual(["The skill", "The skill · 1 tip", "The skill · 3 tips"]);
  });
  it("are never worded as problems", () => {
    for (const t of [...patternTips(gcp), ...standardTips(logging)]) expect(t.text).not.toMatch(/\b(error|must be fixed|to fix|invalid)\b/i);
  });
});

describe("a withdrawn skill", () => {
  it("says the actual cause and what it means for engineers", async () => {
    const { withdrawnWords, withdrawnCount } = await import("../skillTips");
    expect(withdrawnWords("process", { title: "Request an Azure landing zone", status: "draft" }))
      .toBe("“Request an Azure landing zone” was unpublished and is a draft again. Engineers can no longer find or download this skill; it comes back when the pattern is published.");
    expect(withdrawnWords("standard", { title: "Dependency updates", status: "deprecated" }))
      .toBe("“Dependency updates” was retired. Engineers can no longer find or download this skill; it comes back if the standard is brought back.");
    expect(withdrawnWords("process", undefined)).toBe("The pattern it was made from was deleted. Engineers can no longer find or download this skill. The last version is kept for reference.");
    expect([withdrawnCount(1), withdrawnCount(3)]).toEqual([
      "1 of these is withdrawn: engineers can no longer find or download it.",
      "3 of these are withdrawn: engineers can no longer find or download them.",
    ]);
  });
});

describe("the Guide's list of tips", () => {
  it("knows where every tip leads, so the Guide (which lists them from here) shows every one", async () => {
    const { TIP_GROUPS, TIP_WHERE } = await import("../skillTips");
    expect(Object.keys(TIP_WHERE).sort()).toEqual(Object.keys(TIP_GROUPS).sort());
    const guide = (await import("node:fs")).readFileSync(new URL("../../components/GuidePage.tsx", import.meta.url), "utf8");
    expect(guide).toContain("TIP_WHERE");
    expect(guide).toContain("TIP_GROUPS");
  });
});
