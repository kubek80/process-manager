import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type { Process, Standard } from "../../types";
import { patternTips, standardTips, workbenchLabel } from "../skillTips";

// The tips of the skill workbench stand each on a line the generator writes only when the field
// is there (server/internal/skills/generate.go); they are worked out from the document alone.

const root = path.resolve(__dirname, "../../..");
const read = <T>(f: string): T => JSON.parse(fs.readFileSync(path.join(root, f), "utf8")) as T;
const gcp = read<Process>("processes/request-gcp-project.json");
const logging = read<Standard>("standards/secure-logging.json");
const generator = fs.readFileSync(path.join(root, "server/internal/skills/generate.go"), "utf8");

describe("the tips for a pattern", () => {
  it("name what the sample lacks, each going to its field", () => {
    const tips = patternTips(gcp, new Set(["raise-servicenow-request", "request-github-repository"]));
    expect(tips.map((t) => t.path)).toEqual([
      "prerequisites[0].processId", "prerequisites[1].processId", "prerequisites[2].processId",
      "steps[5].url", "steps[5].outcome", "steps[9].outcome",
    ]);
    expect(tips[0]).toMatchObject({ where: "Prerequisite 1 “Application registered in the CMDB”" });
    expect(tips[3].where).toBe("Step 6 “Ask for clarification”".replace("Ask for clarification", gcp.steps[5].title));
  });
  it("say when a pattern is short of words, of a lead time or of exact actions", () => {
    const thin: Process = { ...gcp, summary: "Get one.", estimatedDuration: undefined, prerequisites: [],
      steps: [{ id: "a", title: "", actor: "me", type: "task", next: [] }] };
    const tips = patternTips(thin, new Set());
    expect(tips.map((t) => t.key)).toEqual(["summary", "lead", "ins:a", "out:a"]);
    expect(tips.find((t) => t.key === "ins:a")?.where).toBe("Step 1 (no name yet)");
    // a step that says its duration is enough for the lead time
    expect(patternTips({ ...thin, steps: [{ ...thin.steps[0], duration: "1 day" }] }, new Set()).map((t) => t.key)).not.toContain("lead");
  });
  it("say when a sub-pattern has no skill to hand over to, and only then", () => {
    const sub: Process = { ...gcp, prerequisites: [], steps: [{ id: "s", title: "Raise it", actor: "me", type: "subprocess", subProcessId: "other", instructions: ["x"], outcome: "y", next: [] }] };
    expect(patternTips(sub, new Set()).map((t) => t.key)).toContain("sub:s");
    expect(patternTips(sub, new Set(["other"])).map((t) => t.key)).not.toContain("sub:s");
  });
});

describe("the tips for a standard", () => {
  it("name what the sample lacks, for the skill and for the review agent", () => {
    expect(standardTips(logging).map((t) => t.key)).toEqual([
      "exception",
      "files:SEC-LOG-01", "files:SEC-LOG-02",
      "ex:SEC-LOG-03", "files:SEC-LOG-03",
      "why:SEC-LOG-04", "ex:SEC-LOG-04", "look:SEC-LOG-04",
      "ex:SEC-LOG-05",
    ]);
    expect(standardTips(logging)[1]).toMatchObject({ path: "requirements[0].review.paths", where: `SEC-LOG-01 “${logging.requirements[0].title}”` });
  });
  it("say when a standard has no scope, a short summary, or a requirement with no steps to comply", () => {
    const thin: Standard = { ...logging, summary: "Logs.", scope: "", exceptionProcessId: "x",
      requirements: [{ ...logging.requirements[0], guidance: [] }] };
    expect(standardTips(thin).map((t) => t.key)).toEqual(["summary", "scope", "how:SEC-LOG-01", "files:SEC-LOG-01"]);
  });
});

describe("the tips", () => {
  it("each stand on a line the generator writes only when the field is there", () => {
    for (const line of ["- Typical lead time:", "If missing: follow the pattern", "- Result:", "which has no skill at the moment", "\"in \"+docs.Name(c.Lists.Tools",
      "%s: <%s>", "- Scope:", "Follow the pattern “%s”%s.", "Why: %s", "How to comply:", "Suggest as the fix:", "codeBlocks(&b, \"Good\"",
      "Not checked in this review", "Files: `%s`", "if s.Actor == \"me\""]) expect(generator).toContain(line);
  });
  it("are counted on the switch", () => {
    expect([workbenchLabel(0), workbenchLabel(1), workbenchLabel(3)]).toEqual(["The skill", "The skill · 1 tip", "The skill · 3 tips"]);
  });
  it("are never worded as problems", () => {
    for (const t of [...patternTips(gcp, new Set()), ...standardTips(logging)]) expect(t.text).not.toMatch(/\b(error|must be fixed|to fix|invalid)\b/i);
  });
});
