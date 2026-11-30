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
import { STEP_META } from "../stepMeta";

/**
 * "process" as a word a person reads, also at the end of a sentence ("Publish this process."), but
 * not inside code: processId, process.env, process-editor, /api/processes, "process" as a value.
 */
const PROCESS_WORD = /(?<![\w/.\-"'=#@])[Pp]rocess(?:es)?(?![\w/\-"'=@(]|\.\w)/;
/** kept on purpose: a standard's "exception process", the earlier product name, the Guide's word on links saved before */
const KEPT = /[Ee]xception process|Process Manager|used to be called processes/g;

/**
 * "pattern" for something that is not the document: the tag (an architecture), a file pattern. A
 * bare "pattern" only ever means the document. This sees only the phrasings listed here; a new way
 * of saying it ("the patterns it is tagged with") is not caught.
 */
const NOT_THE_DOCUMENT = /architecture patterns?|patterns? (?:is|are) only a tag|file patterns?|patterns? per row|(?:tagged with|chosen|selected) (?:the )?patterns\b|portal lists(?: no)? patterns|particular pattern\b|pattern(?:’|')s name or one of its other names/i;
/** kept on purpose: the Guide says what the architectures used to be called */
const KEPT_TAG = /used to be called architecture patterns/g;

const root = path.resolve(__dirname, "../..");
const filesIn = (...dirs: string[]) => dirs.flatMap((d) => fs.readdirSync(path.join(root, d), { recursive: true }).map((f) => path.join(d, String(f))));

/** Every quoted text and JSX text of the app, the components and the page logic; comments are left out. */
function appTexts(): { f: string; t: string }[] {
  const files = filesIn("components", "lib", "guide").concat(["App.tsx"]).filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes("__tests__") && !f.endsWith(".generated.js"));
  const out: { f: string; t: string }[] = [];
  for (const f of files) {
    const src = fs.readFileSync(path.join(root, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
    const texts = [...src.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`|>([^<>{}\n]*[A-Za-z][^<>{}\n]*)</g)]
      // class names are code: `className="kind-link process"` names the style of the kind
      .filter((m) => !/className=\{?$/.test(src.slice(Math.max(0, (m.index ?? 0) - 11), m.index)))
      .map((m) => ({ t: (m[1] ?? m[2] ?? m[3] ?? m[4] ?? "").replace(/\$\{[^}]*\}/g, " "), jsx: m[4] !== undefined }));
    // a text a person reads has a space between words (ids, keys and class names do not), or is a word between tags
    for (const { t, jsx } of texts) if (/[A-Za-z] [A-Za-z]/.test(t) || (jsx && /^\s*[A-Za-z]+\s*$/.test(t))) out.push({ f, t });
  }
  return out;
}

describe("the words people read", () => {
  // "service" is the thing a team performs; the kind of step that asks for one is a "Service request",
  // on the map, in the legend and the kind picker, and in the skill ("(service request, 1 working day)")
  it("call the kind of step that asks a team a Service request, and nowhere a front-door form", () => {
    expect(STEP_META.service.label).toBe("Service request");
    const generator = fs.readFileSync(path.join(root, "../server/internal/skills/generate.go"), "utf8");
    expect(generator).toMatch(/case "service":\s*return "service request"/);
    const said = appTexts().filter(({ t }) => /front-door/i.test(t)).map(({ f, t }) => `${f}: ${t}`);
    expect(said).toEqual([]);
  });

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

  it("catches the word process where a person would read it, and not in code", () => {
    for (const said of ["Publish this process.", "All processes.", "Open the process", "Processes", "the process: a step", "this process, then", "“process”"]) expect(said).toMatch(PROCESS_WORD);
    for (const code of ["process.env.CI", "processId", "subProcessId", "process-editor", "/api/processes", "kind === \"process\"", "process-request-gcp-project", "processes/x.json"]) expect(code).not.toMatch(PROCESS_WORD);
  });

  it("never show the word process in the text of the app's pages", () => {
    // not the code map, written for developers, who read the code's names there
    const found = appTexts().filter(({ t }) => PROCESS_WORD.test(t.replace(KEPT, ""))).map(({ f, t }) => `${f}: ${t.slice(0, 120)}`);
    expect(found).toEqual([]);
  });

  it("catches pattern used for the tag or a file", () => {
    for (const said of ["A pattern is only a tag", "when the portal lists patterns", "the chosen patterns", "the portal lists no patterns", "One pattern per row", "2 file patterns", "Architecture patterns", "not about a particular pattern", "a pattern’s name or one of its other names", "tagged with the patterns"]) expect(said).toMatch(NOT_THE_DOCUMENT);
    for (const said of ["Patterns and standards are tagged with the architectures", "All patterns", "No pattern matches.", "the pattern is truly about systems built that way", "a step of a pattern"]) expect(said).not.toMatch(NOT_THE_DOCUMENT);
  });

  it("never use pattern for the tag or a file, in the app, the server's sentences, the formats, the content and the documents", () => {
    const found = appTexts().filter(({ t }) => NOT_THE_DOCUMENT.test(t.replace(KEPT_TAG, ""))).map(({ f, t }) => `src/${f}: ${t.slice(0, 120)}`);
    const repo = path.resolve(root, "..");
    // the server's string literals (what it answers and what agents read), not its tests
    const server = (fs.readdirSync(path.join(repo, "server"), { recursive: true }) as string[]).map(String).filter((f) => f.endsWith(".go") && !f.endsWith("_test.go") && !f.startsWith(".bin"));
    for (const f of server) for (const m of fs.readFileSync(path.join(repo, "server", f), "utf8").matchAll(/"(?:[^"\\\n]|\\.)*"|`[^`]*`/g)) if (NOT_THE_DOCUMENT.test(m[0])) found.push(`server/${f}: ${m[0].slice(0, 120)}`);
    // the formats, the prompts, the sample and demo content and the documents, read as text
    const texts = ["schema", "processes", "standards", "catalog", "demo", "docs", ".claude/skills"].flatMap((d) => (fs.readdirSync(path.join(repo, d), { recursive: true }) as string[]).map((f) => path.join(d, String(f))))
      .filter((f) => /\.(json|md)$/.test(f)).concat(["README.md", "CLAUDE.md", "deploy/cloudrun/README.md"]);
    for (const f of texts) fs.readFileSync(path.join(repo, f), "utf8").split("\n").forEach((line, i) => { if (NOT_THE_DOCUMENT.test(line.replace(KEPT_TAG, ""))) found.push(`${f}:${i + 1}: ${line.trim().slice(0, 120)}`); });
    expect(found).toEqual([]);
  });

  it("never put a kind of the data into a sentence: its word comes from kinds.ts", () => {
    // `the ${kind}` would read "the process"; a kind of document is said with kindNoun / kindNouns.
    // Kinds of groups (team, platform, practice) are words already and may stand in a sentence.
    const GROUP_KINDS = ["lib/users.ts", "lib/validate.ts", "components/UsersSection.tsx"];
    const files = filesIn("components", "lib")
      .concat(["App.tsx"]).filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes("__tests__") && !GROUP_KINDS.includes(f));
    const found = files.flatMap((f) => [...fs.readFileSync(path.join(root, f), "utf8").matchAll(/\b(?:this|the|a|an|All|New|of|retired)\s+\$?\{[\w.]*[kK]ind\}/g)].map((m) => `${f}: ${m[0]}`));
    expect(found).toEqual([]);
  });
});
