import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STUCK } from "../focus";

// Rule 1: what sticks across the page is one list. focus.ts measures it for the page's scroll padding;
// styles.css keeps what is inside a stuck bar from being scrolled out from under the bar itself.
describe("the stuck bars", () => {
  it("are the same list in focus.ts and in the stylesheet", () => {
    const css = readFileSync("src/styles.css", "utf8");
    const rule = css.match(/:is\(([^)]*\[data-stuck\])\), :is\(\1\) \* \{ scroll-margin-top: calc\(-1 \* var\(--stuck-top, 56px\)\); scroll-margin-bottom: calc\(-1 \* var\(--stuck-bottom, 0px\)\); \}/);
    expect(rule, "the rule for what is inside a stuck bar").not.toBeNull();
    expect(rule![1]).toBe(STUCK);
  });
});
