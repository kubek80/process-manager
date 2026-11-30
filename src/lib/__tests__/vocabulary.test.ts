// The words people read: a how-to document is a "pattern", the tag is "Architectures". The data,
// the API and the code keep "process" and the lists' key "patterns"; only the words change.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { KIND_NOUN, kindNoun, kindNouns } from "../kinds";
import { KIND_LABEL } from "../search";
import { ROLES } from "../users";
import { ACTION, describeEntry } from "../activity";
import { roleLabel } from "../rights";

/** "process" as a word a person reads (not processId, process.env, process-editor, /api/processes) */
const PROCESS_WORD = /(?<![\w/.\-"'=#@])[Pp]rocess(?:es)?(?![\w/\-"'=@.(])/;
/** kept on purpose: a standard's "exception process", the earlier product name, the Guide's word on links saved before */
const KEPT = /[Ee]xception process|Process Manager|still called processes/g;

describe("the words people read", () => {
  it("call a document of the kind process a pattern", () => {
    expect(KIND_NOUN.process).toEqual({ one: "pattern", many: "patterns" });
    expect([kindNoun("process"), kindNouns("process"), kindNoun("standard")]).toEqual(["pattern", "patterns", "standard"]);
    expect(KIND_LABEL).toEqual({ process: "Patterns", standard: "Standards" });
  });

  it("name the role that edits every pattern a Pattern editor, with its id kept", () => {
    expect(ROLES["process-editor"].label).toBe("Pattern editor");
    for (const r of Object.values(ROLES)) expect(`${r.label} ${r.can} ${r.scopeLabel ?? ""} ${r.always ?? ""}`).not.toMatch(PROCESS_WORD);
    expect(roleLabel({ processes: true } as Parameters<typeof roleLabel>[0])).toContain("Pattern editor");
  });

  it("say pattern in the activity log, also for entries written before", () => {
    for (const words of Object.values(ACTION)) expect(words).not.toMatch(PROCESS_WORD);
    const old = describeEntry({ action: "request.create", target: "12", email: "sam@example.com", name: "Sam", detail: "Asked for a process: “Order a laptop”", at: "2026-11-02T10:00:00Z" } as Parameters<typeof describeEntry>[0], { process: {}, standard: {} });
    expect(old.words).toBe("asked for a new pattern:");
    const feedback = describeEntry({ action: "feedback.fixed", target: "process request-gcp-project", email: "sam@example.com", name: "Sam", detail: "", at: "2026-11-02T10:00:00Z" } as Parameters<typeof describeEntry>[0], { process: { "request-gcp-project": "Request a GCP project" }, standard: {} });
    expect(`${feedback.words} ${feedback.target?.text}`).toBe("marked feedback as fixed on the pattern “Request a GCP project”");
  });

  it("never show the word process in the text of the app's pages", () => {
    // every quoted text and JSX text of the app, the components and the page logic (not the code map,
    // written for developers, who read the code's names there); comments are left out
    const root = path.resolve(__dirname, "../..");
    const files = ["components", "lib", "guide"].flatMap((d) => fs.readdirSync(path.join(root, d), { recursive: true }).map((f) => path.join(d, String(f))))
      .concat(["App.tsx"]).filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes("__tests__") && !f.endsWith(".generated.js"));
    const found: string[] = [];
    for (const f of files) {
      const src = fs.readFileSync(path.join(root, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
      const texts = [...src.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`|>([^<>{}\n]*[A-Za-z][^<>{}\n]*)</g)]
        // class names are code: `className="kind-link process"` names the style of the kind
        .filter((m) => !/className=\{?$/.test(src.slice(Math.max(0, (m.index ?? 0) - 11), m.index)))
        .map((m) => ({ t: (m[1] ?? m[2] ?? m[3] ?? m[4] ?? "").replace(/\$\{[^}]*\}/g, " "), jsx: m[4] !== undefined }));
      for (const { t, jsx } of texts) {
        // a text a person reads has a space between words (ids, keys and class names do not), or is a word between tags
        if (!/[A-Za-z] [A-Za-z]/.test(t) && !(jsx && /^\s*[A-Za-z]+\s*$/.test(t))) continue;
        if (PROCESS_WORD.test(t.replace(KEPT, ""))) found.push(`${f}: ${t.slice(0, 120)}`);
      }
    }
    expect(found).toEqual([]);
  });

  it("never put a kind of the data into a sentence: its word comes from kinds.ts", () => {
    // `the ${kind}` would read "the process"; a kind of document is said with kindNoun / kindNouns.
    // Kinds of groups (team, platform, practice) are words already and may stand in a sentence.
    const GROUP_KINDS = ["lib/users.ts", "lib/validate.ts", "components/UsersSection.tsx"];
    const root = path.resolve(__dirname, "../..");
    const files = ["components", "lib"].flatMap((d) => fs.readdirSync(path.join(root, d), { recursive: true }).map((f) => path.join(d, String(f))))
      .concat(["App.tsx"]).filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes("__tests__") && !GROUP_KINDS.includes(f));
    const found = files.flatMap((f) => [...fs.readFileSync(path.join(root, f), "utf8").matchAll(/\b(?:this|the|a|an|All|New|of|retired)\s+\$?\{[\w.]*[kK]ind\}/g)].map((m) => `${f}: ${m[0]}`));
    expect(found).toEqual([]);
  });
});
