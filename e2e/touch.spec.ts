import { expect, test, type Browser, type Page } from "@playwright/test";
import { ALEX, DANA, RILEY, SAM, open, signIn } from "./helpers";

// One touch rule (src/styles.css, `@media (pointer: coarse)`): with a finger everything pressed is
// at least 44 pixels high - buttons of every size, segments, tabs, choices and fields, folds,
// menu items, the workbench's tips; an icon button is 44 by 44. Small links inside running text
// stay the size of the text. This goes through the main screens on a phone and a tablet with a
// coarse pointer and names every control below 44.
//
// A full-page screenshot drops the coarse-pointer emulation for the rest of a context, so this
// file takes none.

const SIZES = [{ width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1024, height: 768 }];

async function touchPage(browser: Browser, size: { width: number; height: number }, who: string): Promise<Page> {
  const context = await browser.newContext({ viewport: size, hasTouch: true, isMobile: true, baseURL: test.info().project.use.baseURL });
  const page = await context.newPage();
  await signIn(page, who);
  return page;
}

/** Every control a finger presses that is shown and smaller than 44 pixels high (or wide, for an icon button). */
async function tooSmall(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const coarse = matchMedia("(pointer: coarse)").matches;
    if (!coarse) return ["the page does not have a coarse pointer"];
    const sel = "button, a.btn, [role=button], [role=tab], [role=menuitem], [role=radio], select, summary, .seg-item, .tab, input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=hidden]):not([type=file])";
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      if (r.width < 2 || r.height < 2 || s.visibility === "hidden" || s.display === "none" || el.closest("[hidden], [aria-hidden=true], .sr-only")) continue;
      // a small link-like button inside running text stays the size of the text
      if (el.matches(".link-btn") && el.closest("p, li, dd")) continue;
      // inside the map, the blocks are the drawing (one Tab stop, the arrow keys); inside text editors, the text
      // (the editing map's own buttons, "Insert a step between" and "Add a step after", are pressed: they count)
      if (el.closest(".flow-canvas, .rich-edit-area, .cm-editor") && !el.matches(".edge-add, .block-add")) continue;
      const name = `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).join(".") : ""} “${(el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 30)}”`;
      if (r.height < 43.5) out.push(`${name}: ${Math.round(r.height)} high`);
      else if (el.matches(".icon-btn") && r.width < 43.5) out.push(`${name}: ${Math.round(r.width)} wide`);
    }
    return out;
  });
}

const SCREENS: { name: string; who: string; hash: string; then?: (page: Page) => Promise<void> }[] = [
  { name: "the Standards list", who: SAM, hash: "/standards" },
  { name: "a standard's page", who: SAM, hash: "/s/secure-logging/doc" },
  { name: "its Skills tab", who: SAM, hash: "/s/secure-logging/skills" },
  { name: "Services", who: SAM, hash: "/services" },
  { name: "a service", who: SAM, hash: "/service/dns-record-change" },
  { name: "a team", who: SAM, hash: "/team/dns-team" },
  { name: "an architecture", who: ALEX, hash: "/architecture/api-first" },
  { name: "the account pop-up", who: SAM, hash: "/", then: async (page) => { await page.locator(".user-btn").tap(); await expect(page.locator(".user-pop")).toBeVisible(); } },
  { name: "Admin › Skills", who: DANA, hash: "/admin/skills" },
  { name: "a pattern's editing screen (the map)", who: ALEX, hash: "/p/request-gcp-project/edit" },
  { name: "a standard's editing screen (what readers will see)", who: RILEY, hash: "/s/secure-logging/edit" },
  {
    name: "the editing screen with the workbench", who: RILEY, hash: "/s/secure-logging/edit",
    then: async (page) => { await page.getByRole("button", { name: /^The skill/ }).first().tap(); await expect(page.locator(".workbench")).toBeVisible(); },
  },
];

for (const size of SIZES) {
  test(`at ${size.width} pixels with a finger, everything pressed is at least 44 pixels high`, async ({ browser }) => {
    test.setTimeout(120_000);
    for (const screen of SCREENS) {
      const page = await touchPage(browser, size, screen.who);
      await open(page, screen.hash);
      await expect(page.locator(".main-region, main").first()).toBeVisible();
      await page.waitForLoadState("networkidle");
      await screen.then?.(page);
      await page.waitForTimeout(300);
      expect(await tooSmall(page), `${screen.name} at ${size.width}`).toEqual([]);
      // and nothing runs over the side of the screen
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${screen.name} at ${size.width}: sideways`).toBeLessThanOrEqual(0);
      await page.context().close();
    }
  });
}

test("on a phone the Cards and Rows switch shows icons and is named by its words, not only a title", async ({ browser }) => {
  const page = await touchPage(browser, { width: 390, height: 844 }, SAM);
  await open(page, "/standards");
  const cards = page.getByRole("radio", { name: "Cards", exact: true });
  await expect(cards).toBeVisible();
  await expect(page.getByRole("radio", { name: "Rows", exact: true })).toBeVisible();
  // the words are for screen readers only: the segment is its icon
  expect((await cards.boundingBox())!.width).toBeLessThan(60);
  await page.context().close();
});

test("on a phone the portal's name is whole beside the Menu or left out, never cut", async ({ browser }) => {
  for (const width of [390, 360, 320]) {
    const page = await touchPage(browser, { width, height: 700 }, SAM);
    await open(page, "/standards");
    const name = page.locator(".topbar .brand-name");
    await page.waitForTimeout(300);
    // whole, or left out altogether: never cut
    if (await name.isVisible()) expect(await name.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), `${width}`).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}`).toBeLessThanOrEqual(0);
    if (width === 390) await expect(name).toBeVisible();
    await page.context().close();
  }
});

test("a long line of code in a service's description or a skill scrolls by itself; the page never gets wider than a phone", async ({ browser, request }) => {
  const page = await touchPage(browser, { width: 390, height: 844 }, SAM);
  // the sample's DNS service has a block of code; a long line is made of it here, as the page would show it
  await open(page, "/service/dns-record-change");
  await expect(page.locator(".svc-description pre")).toBeVisible();
  await page.locator(".svc-description pre code").evaluate((c) => { c.textContent = "dig +short " + "very-long-host-name.".repeat(20) + "example.com"; });
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const pre = page.locator(".svc-description pre");
  expect(await pre.evaluate((p) => p.getBoundingClientRect().right)).toBeLessThanOrEqual(390);
  // a skill on a phone: its code wraps, so nothing scrolls sideways at all
  await open(page, "/p/request-gcp-project/skills");
  await expect(page.locator(".skill-formatted")).toBeVisible();
  await page.locator(".skill-formatted").evaluate((box) => {
    const pre = document.createElement("pre"); pre.className = "md-code"; const code = document.createElement("code");
    code.textContent = "gcloud projects create " + "a-very-long-project-identifier-".repeat(8); pre.appendChild(code); box.querySelector(".markdown")?.appendChild(pre);
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  void request;
  await page.context().close();
});
