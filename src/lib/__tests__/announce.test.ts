import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { announce, announcerForTest, REPEAT_MS } from "../announce";

// One announcer: two lasting live regions (index.html), emptied and then filled, so that each message
// is heard; the same words not twice in a row within a moment.
describe("the announcer", () => {
  const regions = { polite: { textContent: "" as string | null }, assertive: { textContent: "" as string | null } };
  beforeEach(() => { vi.useFakeTimers(); regions.polite.textContent = ""; regions.assertive.textContent = ""; announcerForTest((how) => regions[how]); });
  afterEach(() => vi.useRealTimers());

  it("puts the words into the polite region a moment after emptying it", () => {
    regions.polite.textContent = "Before.";
    expect(announce("Requirement   SEC-LOG-01 deleted.  Undo is in the message.", "polite", 1000)).toBe(true);
    expect(regions.polite.textContent).toBe("");
    vi.advanceTimersByTime(100);
    expect(regions.polite.textContent).toBe("Requirement SEC-LOG-01 deleted. Undo is in the message.");
  });
  it("says what went wrong in the assertive region", () => {
    announce("The lists could not be saved.", "assertive", 1000);
    vi.advanceTimersByTime(100);
    expect(regions.assertive.textContent).toBe("The lists could not be saved.");
    expect(regions.polite.textContent).toBe("");
  });
  it("never says the same words twice in a row within a moment, and says them again later", () => {
    expect(announce("Copied.", "polite", 1000)).toBe(true);
    expect(announce("Copied.", "polite", 1000 + REPEAT_MS - 1)).toBe(false);
    expect(announce("Copied.", "polite", 1000 + REPEAT_MS + 1)).toBe(true);
    expect(announce("   ", "polite", 5000)).toBe(false);
  });
});

describe("two messages in the same moment", () => {
  it("are said in turn, the first first: an action's message is not overwritten by the bar's state", async () => {
    const { announce: say, announcerForTest: use } = await import("../announce");
    const region = { textContent: "" as string | null };
    vi.useFakeTimers();
    use(() => region);
    say("Step “Split the data” deleted. Undo is in the message.", "polite", 5000);
    say("Unpublished changes. Readers still see version 7.", "polite", 5005);
    vi.advanceTimersByTime(100);
    expect(region.textContent).toBe("Step “Split the data” deleted. Undo is in the message. Unpublished changes. Readers still see version 7.");
    vi.useRealTimers();
  });
});
