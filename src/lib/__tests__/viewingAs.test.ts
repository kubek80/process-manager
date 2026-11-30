import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";

// Rule: while an admin views the portal as somebody else, every control that would change
// something is unavailable in one way (`whileViewing` in ui.tsx: focusable, aria-disabled, the
// viewing-as sentence its description). Never native `disabled` or a lone `title` fed by the
// viewing-as sentence (`useChangeBlocked`).
describe("controls while viewing as somebody else", () => {
  it("are never natively disabled by the viewing-as sentence, nor given it only as a title", () => {
    const dir = "src/components";
    const found: string[] = [];
    for (const f of readdirSync(dir).filter((f) => f.endsWith(".tsx"))) {
      const src = readFileSync(`${dir}/${f}`, "utf8");
      const names = [...src.matchAll(/const (\w+)(?::[^=]+)? = useChangeBlocked\(\)/g)].map((m) => m[1]);
      for (const name of new Set(names)) {
        src.split("\n").forEach((line, i) => {
          if (new RegExp(`disabled=\\{[^}]*(?:!!|(?<!!))\\b${name}\\b`).test(line)) found.push(`${f}:${i + 1} disabled by ${name}`);
          if (new RegExp(`title=\\{${name}\\b\\s*(\\|\\||\\?\\?|\\})`).test(line)) found.push(`${f}:${i + 1} title from ${name}`);
          if (/\bdisabled\b(?!=)/.test(line) && new RegExp(`\\b${name}\\b`).test(line) && /<button[^>]*\sdisabled[\s>]/.test(line)) found.push(`${f}:${i + 1} disabled`);
        });
      }
    }
    expect(found).toEqual([]);
  });
});
