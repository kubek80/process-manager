import { expect, test, type Page } from "@playwright/test";
import { ALEX, DANA, SAM, open, signIn } from "./helpers";

// Paper shows what the screen shows: the tab that is open, the dialog that is open; code wraps,
// typed links print their address, a request prints its form's address, every page ends with the
// printed-from line, and controls stay off paper.

async function printed(page: Page) {
  await page.emulateMedia({ media: "print" });
  await page.waitForTimeout(300);
}
/** Nothing wider than its box: code wraps on paper instead of being cut at the right edge. */
const nothingCut = (page: Page) => page.evaluate(() =>
  [...document.querySelectorAll<HTMLElement>("pre, code, .md-code, .skill-content")].filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1)
    .map((e) => `${e.className || e.tagName} ${[...e.querySelectorAll<HTMLElement>("*")].filter((c) => c.getBoundingClientRect().right > e.getBoundingClientRect().right + 1).slice(0, 3).map((c) => `${c.tagName}.${c.className}`).join(",")}`));
const shown = (page: Page, selector: string) => page.locator(selector).evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetParent !== null || getComputedStyle(e).display !== "none").length);

test("a service's page prints its request form's address, its links' addresses, wrapped code and the printed-from line", async ({ page }) => {
  await signIn(page, SAM);
  await open(page, "/service/dns-record-change");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("DNS record change");
  await printed(page);
  await expect(page.locator(".svc-ask .svc-print-form")).toBeVisible();
  await expect(page.locator(".svc-ask .svc-print-form")).toContainText("https://");
  await expect(page.locator(".svc-ask a.btn")).toBeHidden();
  await expect(page.locator(".svc-host")).toBeHidden();
  await expect(page.locator(".print-foot")).toContainText(/DNS record change · printed .* from http/);
  await expect(page.locator(".share-btn")).toBeHidden();
  expect(await nothingCut(page)).toEqual([]);
});

test("the Skills tab prints the skill shown, with its version; Admin › Skills prints only the skill", async ({ page }) => {
  await signIn(page, DANA);
  await open(page, "/p/request-gcp-project/skills");
  await expect(page.locator(".skill-formatted")).toBeVisible();
  await printed(page);
  await expect(page.locator(".skill-print-head")).toBeVisible();
  await expect(page.locator(".skill-print-head")).toContainText(/Skill of the pattern “Request a GCP project”/);
  await expect(page.locator(".skill-print-head")).toContainText(/Version \d+/);
  await expect(page.locator(".skill-formatted")).toBeVisible();
  await expect(page.locator(".list-view")).toHaveCount(0); // not the checklist
  await expect(page.locator(".print-foot")).toContainText(/Pattern: Request a GCP project · Version \d+ · printed/);
  await expect(page.locator(".skill-text-bar")).toBeHidden();
  expect(await nothingCut(page)).toEqual([]);
  await page.emulateMedia({ media: "screen" });
  await open(page, "/admin/skills/process-request-gcp-project");
  await expect(page.locator(".skill-panel")).toBeVisible();
  await printed(page);
  await expect(page.locator(".admin-nav")).toBeHidden();
  await expect(page.locator(".skills-split > .cat-list")).toBeHidden();
  await expect(page.locator(".skill-print-head")).toBeVisible();
  await expect(page.locator(".print-foot")).toHaveCount(1);
});

test("the map and the requirements print as before; the versions dialog open prints the versions", async ({ page }) => {
  await signIn(page, ALEX);
  await open(page, "/s/secure-logging/doc");
  await page.locator(".doc-head button.version-tag").click();
  const dialog = page.getByRole("dialog", { name: /^Versions of/ });
  await expect(dialog).toBeVisible();
  await printed(page);
  await expect(dialog).toBeVisible();
  await expect(page.locator(".reqs")).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await page.keyboard.press("Escape");
  await printed(page);
  await expect(page.locator(".reqs")).toBeVisible();
  await expect(page.locator(".print-foot")).toContainText(/Secure logging · Version \d+/);
});

test("a printed list says its filters in words and leaves its controls off; every card's summary is whole", async ({ page }) => {
  await signIn(page, SAM);
  await open(page, "/services?team=dns-team");
  await expect(page.locator(".svc-card, .card").first()).toBeVisible();
  await printed(page);
  expect(await shown(page, ".search-box:visible, .filter-clear:visible, .page-size:visible, .svc-team-filter:visible")).toBe(0);
  await expect(page.locator(".filter-chip svg").first()).toBeHidden();
  await expect(page.locator(".filter-chip").first()).toContainText("Performed by");
  await expect(page.locator(".print-foot")).toContainText(/Services · printed/);
  // a request on a card prints its form's address
  await expect(page.locator(".svc-print-form").first()).toBeVisible();
  await page.emulateMedia({ media: "screen" });
  await open(page, "/architecture/api-first");
  await expect(page.locator(".card").first()).toBeVisible();
  await printed(page);
  const clamped = await page.locator(".card-summary").evaluateAll((els) => els.filter((e) => getComputedStyle(e).webkitLineClamp !== "none" && getComputedStyle(e).webkitLineClamp !== "").length);
  expect(clamped).toBe(0);
  await expect(page.locator(".print-foot")).toContainText(/API-first · printed/);
});

test("the versions print ends with the printed-from line; the editing screen prints one line; Statistics prints its table whole", async ({ page }) => {
  await signIn(page, DANA);
  await open(page, "/s/secure-logging/doc");
  await page.locator(".doc-head button.version-tag").click();
  await expect(page.getByRole("dialog", { name: /^Versions of/ })).toBeVisible();
  await printed(page);
  await expect(page.locator(".versions-dialog .print-foot")).toContainText(/^Versions of “Secure logging” · printed /);
  await page.emulateMedia({ media: "screen" });
  await page.keyboard.press("Escape");
  // a standard's last line says when it was first published and last reviewed
  await printed(page);
  await expect(page.locator(".print-foot")).toContainText(/first published .* last reviewed /);
  await page.emulateMedia({ media: "screen" });
  await open(page, "/s/secure-logging/edit");
  await expect(page.locator(".edit-bar")).toBeVisible();
  await printed(page);
  await expect(page.locator(".edit-print-note")).toHaveText("This is the editing screen of the standard, a draft not yet published. Open the reader's page to print.");
  await expect(page.locator(".edit-screen")).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await open(page, "/admin/statistics");
  await expect(page.locator(".stat-table").first()).toBeVisible();
  await printed(page);
  const wide = await page.locator(".stat-table").first().evaluate((t) => t.getBoundingClientRect().right - (t.closest(".page") ?? document.body).getBoundingClientRect().right);
  expect(wide).toBeLessThanOrEqual(1);
  await expect(page.locator(".stat-table").first().locator("thead th").first()).not.toHaveText("");
});
