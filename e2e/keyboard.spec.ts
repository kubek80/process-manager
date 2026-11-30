import { expect, test, type Page } from "@playwright/test";
import { ALEX, CSRF, DANA, RILEY, SAM, open, signIn } from "./helpers";

// Rule 1: whatever takes the keyboard is wholly visible, never under the top bar, the tabs, Admin's
// save bar, the editing bar or any other bar stuck to the window (src/lib/focus.ts keeps the page's
// scroll padding at the bars' real heights). Tab forwards and Shift+Tab backwards through the main
// screens at 200 % (683 x 384), a laptop and a phone, and after every key the focused element is
// what is drawn at several points of its box.

/** Whether the focused element is covered at any of the points sampled inside its box (and the window). */
async function covered(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body || el === document.documentElement) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return null;
    // a large region (a page's main, a scrolling box) is never wholly in view: its top is what counts
    const tall = r.height > innerHeight * 0.6;
    const xs = [r.left + Math.min(6, r.width / 3), r.left + r.width / 2, r.right - Math.min(6, r.width / 3)];
    const ys = tall ? [Math.max(r.top + 4, 0)] : [r.top + Math.min(4, r.height / 3), r.top + r.height / 2, r.bottom - Math.min(4, r.height / 3)];
    const name = `${el.tagName.toLowerCase()} “${(el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 40)}”`;
    for (const x of xs) for (const y of ys) {
      if (x < 0 || x >= innerWidth) continue;
      if (y < 0 || y >= innerHeight) return `${name} is outside the window (${Math.round(y)})`;
      const at = document.elementFromPoint(x, y);
      if (!at) continue;
      if (at === el || el.contains(at) || at.contains(el)) continue;
      // a mark drawn over its own block's corner (the step's number), hidden from assistive technology
      if (at.closest("[aria-hidden=true]") && !at.closest(".topbar, .edit-bar, .cat-toolbar, .tabs-row")) continue;
      // a label drawn over its own control, a tooltip of its own
      if (at.closest("label")?.contains(el)) continue;
      return `${name} is under ${at.tagName.toLowerCase()}.${String(at.className).split(" ")[0]} at ${Math.round(x)},${Math.round(y)}`;
    }
    return null;
  });
}

const SCREENS: { name: string; who: string; hash: string; then?: (page: Page) => Promise<void> }[] = [
  { name: "a standard's page", who: SAM, hash: "/s/secure-logging/doc" },
  { name: "the Standards list", who: SAM, hash: "/standards" },
  { name: "a pattern's page", who: SAM, hash: "/p/onboard-api-to-apigee/flow" },
  { name: "an architecture's page", who: ALEX, hash: "/architecture/api-first" },
  { name: "Tools", who: SAM, hash: "/tools/patterns" },
  { name: "Admin › Services with unsaved changes", who: ALEX, hash: "/admin/services/dns-record-change", then: async (page) => { await page.getByRole("textbox", { name: /^Summary/ }).fill("A changed summary."); } },
  { name: "Admin › Skills", who: DANA, hash: "/admin/skills" },
  { name: "Theming", who: DANA, hash: "/admin/theming" },
  { name: "the editing screen", who: RILEY, hash: "/s/secure-logging/edit" },
];

for (const size of [{ width: 683, height: 384 }, { width: 1366, height: 768 }, { width: 390, height: 844 }]) {
  test(`at ${size.width} x ${size.height}, the keyboard is never under a bar, forwards or backwards`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize(size);
    // no transition between keys: what is measured is where things end
    await page.emulateMedia({ reducedMotion: "reduce" });
    const problems: string[] = [];
    for (const s of SCREENS) {
      await signIn(page, s.who);
      await open(page, s.hash);
      await expect(page.locator("main, #main").first()).toBeVisible();
      await page.waitForLoadState("networkidle");
      await s.then?.(page);
      await page.locator("body").press("Home").catch(() => undefined);
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      for (let i = 0; i < 28; i++) {
        await page.keyboard.press("Tab");
        const c = await covered(page);
        if (c) problems.push(`${s.name}, Tab ${i + 1}: ${c}`);
        // the editing screen's frame never scrolls: its bar stays at the top
        const moved = await page.evaluate(() => { const f = document.querySelector(".edit-screen"); return f ? f.scrollTop + Math.abs(document.querySelector(".edit-bar")!.getBoundingClientRect().top) : 0; });
        if (moved > 0) problems.push(`${s.name}, Tab ${i + 1}: the editing screen's frame moved by ${moved}`);
      }
      for (let i = 0; i < 28; i++) {
        await page.keyboard.press("Shift+Tab");
        const c = await covered(page);
        if (c) problems.push(`${s.name}, Shift+Tab ${i + 1}: ${c}`);
      }
    }
    expect(problems).toEqual([]);
  });
}

test("a control inside a stuck bar is in view where it is: the page does not move to show it below the bars", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, SAM);
  await open(page, "/guide");
  const button = page.locator(".guide-contents-bar button.guide-contents-btn");
  const sheet = page.getByRole("dialog", { name: "Contents" });
  await button.click();
  await sheet.locator(".guide-toc-group button").nth(5).click();
  await expect(sheet).toHaveCount(0);
  // come to rest after the jump
  await expect.poll(async () => {
    const a = await page.evaluate(() => scrollY);
    await page.waitForTimeout(400);
    return a === (await page.evaluate(() => scrollY)) && a > 1000;
  }, { timeout: 10_000 }).toBe(true);
  const before = await page.evaluate(() => scrollY);
  // a press brings it into view first, as the browser does for whatever is pressed or reached
  await button.click();
  await expect(sheet).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBe(before);
});

// While an admin views as somebody, the View-as band is fixed to the bottom of the window (four
// lines on a narrow phone): it counts as a bottom bar, the top bar stays 56 px, and Tab never
// leaves the keyboard under either.
const LONG = "someone.with.a.rather.long.address.for.the.band@department.example.com";
for (const size of [{ width: 1366, height: 768 }, { width: 390, height: 844 }, { width: 320, height: 640 }]) {
  test(`at ${size.width} x ${size.height}, viewing as a person with a long address, the keyboard is never under the band or the bar`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize(size);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signIn(page, DANA);
    expect((await page.request.post("/api/admin/view-as", { data: { email: LONG }, headers: CSRF })).ok()).toBeTruthy();
    try {
      const problems: string[] = [];
      for (const hash of ["/s/secure-logging/doc", "/standards", "/p/onboard-api-to-apigee/flow", "/services"]) {
        await open(page, hash);
        await expect(page.locator(".viewas-band")).toBeVisible();
        await page.waitForLoadState("networkidle");
        const bars = await page.evaluate(() => {
          const css = getComputedStyle(document.documentElement), band = document.querySelector(".viewas-band")!.getBoundingClientRect();
          return { top: parseFloat(css.getPropertyValue("--stuck-top")), bottom: parseFloat(css.getPropertyValue("--stuck-bottom")), band: Math.ceil(band.height) };
        });
        // the top bar and the tabs that stick under it, never the window (the band was counted as a top bar)
        expect(bars.top, `${hash}: the top bars`).toBeLessThan(size.height / 3);
        expect(Math.abs(bars.bottom - bars.band), `${hash}: the band is the bottom bar`).toBeLessThanOrEqual(2);
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        for (let i = 0; i < 24; i++) {
          await page.keyboard.press("Tab");
          const c = await covered(page);
          if (c) problems.push(`${hash}, Tab ${i + 1}: ${c}`);
        }
        for (let i = 0; i < 24; i++) {
          await page.keyboard.press("Shift+Tab");
          const c = await covered(page);
          if (c) problems.push(`${hash}, Shift+Tab ${i + 1}: ${c}`);
        }
      }
      expect(problems).toEqual([]);
    } finally {
      await page.request.delete("/api/admin/view-as", { headers: CSRF });
    }
  });
}
