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
  it("lets the person's name go first, then folds its places into the Menu, never cutting the portal's name", async () => {
    const { barLayout } = await import("../media");
    const w = { bar: 1366, padding: 48, gaps: 4 * 16, brand: 40, name: 150, places: 900, rest: 80, person: 70 };
    expect(barLayout(w)).toEqual({ person: true, folded: false }); // 1352 of 1366, with 8 to spare
    expect(barLayout({ ...w, bar: 1355 })).toEqual({ person: false, folded: false }); // it keeps a few pixels free
    expect(barLayout({ ...w, bar: 1300 })).toEqual({ person: false, folded: false }); // the person's name gives way
    expect(barLayout({ ...w, bar: 1250 })).toEqual({ person: false, folded: true }); // only then the places fold
    expect(barLayout({ ...w, name: 260 })).toEqual({ person: false, folded: true }); // the portal's name is never cut instead
  });

  it("behind the Menu: the word for where the person is goes first, then the portal's name, whole, never cut", async () => {
    const { menuBarLayout } = await import("../media");
    // a phone of 390: logo, Menu, theme switch, account, gaps and padding take 250
    const w = { bar: 390, base: 250, name: 70, here: 60 };
    expect(menuBarLayout(w)).toEqual({ name: true, here: true }); // 380 of 390
    expect(menuBarLayout({ ...w, name: 120 })).toEqual({ name: true, here: false }); // the word goes first
    expect(menuBarLayout({ ...w, name: 200 })).toEqual({ name: false, here: false }); // a name that does not fit is left out, and the word went before it
    expect(menuBarLayout({ ...w, bar: 300, name: 200 })).toEqual({ name: false, here: false });
  });
});
