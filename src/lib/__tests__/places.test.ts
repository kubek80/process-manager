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
