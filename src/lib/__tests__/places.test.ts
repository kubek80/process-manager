import { describe, expect, it } from "vitest";
import { KIND_ORDER, PLACE_ORDER, sortedPlaces } from "../kinds";

describe("the order of the places", () => {
  it("is Home, then standards, services and patterns, then the rest", () => {
    expect(PLACE_ORDER.slice(0, 4)).toEqual(["home", "standards", "services", "library"]);
    expect(KIND_ORDER).toEqual(["standard", "process"]);
    const given = ["guide", "library", "admin", "home", "requests", "services", "standards", "mine", "tools", "teams", "unknown"].map((key) => ({ key }));
    expect(sortedPlaces(given).map((p) => p.key)).toEqual(["home", "standards", "services", "library", "requests", "mine", "teams", "tools", "guide", "admin", "unknown"]);
  });
});

describe("the top bar", () => {
  it("folds its places into the Menu when they and the whole name do not fit, never cutting the name", async () => {
    const { barFolds } = await import("../media");
    const w = { bar: 1366, padding: 48, gaps: 4 * 16, brand: 40, name: 150, places: 980, rest: 80 };
    expect(barFolds(w)).toBe(false); // 1362 of 1366
    expect(barFolds({ ...w, name: 160 })).toBe(true); // the name would have to be cut
    expect(barFolds({ ...w, bar: 1280 })).toBe(true);
  });
});
