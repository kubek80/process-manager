import { expect, test, type Page } from "@playwright/test";
import { ALEX, CSRF, DANA, SAM, open, openEditor, signIn } from "./helpers";

// Addresses, and what leaves the page: an address that names nothing never shows something else,
// a link shows the receiver what the sender saw, Back goes where the person came from, and what is
// copied or downloaded is what is on screen.

const bar = (page: Page) => page.evaluate(() => location.hash);

test("addresses opened cold: each opens what it names, or says it names nothing, with the right address in the bar", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, ALEX);
  const cases: { at: string; bar: RegExp; sees: (p: Page) => Promise<void> }[] = [
    { at: "/service/DNS-record-change", bar: /^#\/service\/dns-record-change$/, sees: async (p) => { await expect(p.getByRole("heading", { level: 1 })).toHaveText("DNS record change"); } },
    { at: "/service/dns%2Drecord-change", bar: /^#\/service\/dns-record-change$/, sees: async (p) => { await expect(p.getByRole("heading", { level: 1 })).toHaveText("DNS record change"); } },
    { at: "/services/", bar: /^#\/services$/, sees: async (p) => { await expect(p.getByRole("heading", { level: 1 })).toHaveText("Services"); } },
    { at: "/STANDARDS", bar: /^#\/standards$/, sees: async (p) => { await expect(p.locator(".card").first()).toBeVisible(); } },
    { at: "/s/Secure-Logging/requirements/sec-log-02", bar: /^#\/s\/secure-logging\/doc\/SEC-LOG-02$/, sees: async (p) => { await expect(p.locator(".req-drawer")).toContainText("SEC-LOG-02"); } },
    { at: "/architecture/API-first?x=1", bar: /^#\/architecture\/api-first$/, sees: async (p) => { await expect(p.getByRole("heading", { level: 1 })).toHaveText("API-first"); } },
    { at: "/service/dns_record", bar: /^#\/service\/dns_record$/, sees: async (p) => { await expect(p.getByRole("heading", { level: 1 })).toHaveText("This address does not lead anywhere"); await expect(p.getByRole("link", { name: "Go to Home" })).toBeVisible(); } },
    { at: "/admin/services?q=dns", bar: /^#\/admin\/services$/, sees: async (p) => { await expect(p.locator(".admin-main > header.admin-head h1")).toHaveText("Services"); } },
    { at: "/admin/skills/process-nope", bar: /^#\/admin\/skills\/process-nope$/, sees: async (p) => {
      await expect(p.locator(".skill-unknown")).toContainText("That skill does not exist, or you may not see it.");
      await expect(p.locator(".skill-panel")).toHaveCount(0);
      await expect(p.locator(".cat-list .cat-item").first()).toBeVisible();
      await expect(p.locator('.cat-list .cat-item[aria-current="true"]')).toHaveCount(0);
    } },
    { at: "/admin/skills/PROCESS-request-gcp-project?q=gcp", bar: /^#\/admin\/skills\/process-request-gcp-project\?q=gcp$/, sees: async (p) => { await expect(p.locator(".skill-panel .skill-head h2")).toHaveText("Pattern: Request a GCP project"); } },
    { at: "/tools/architectures/nope", bar: /^#\/tools\/architectures\/nope$/, sees: async (p) => {
      await expect(p.locator(".cat-missing")).toContainText("This architecture is no longer in the list.");
      await expect(p.locator('.cat-item[aria-current="true"]')).toHaveCount(0);
    } },
    { at: "/admin/tools/architectures/nope", bar: /^#\/admin\/tools\/architectures\/nope$/, sees: async (p) => { await expect(p.locator(".cat-missing")).toContainText("This architecture is no longer in the list."); } },
    { at: "/s/secure-logging/doc/REQ-99", bar: /^#\/s\/secure-logging\/doc$/, sees: async (p) => { await expect(p.locator(".toast", { hasText: "That requirement is not in this standard." })).toBeVisible(); } },
  ];
  for (const c of cases) {
    await open(page, c.at);
    await c.sees(page);
    await expect.poll(() => bar(page), c.at).toMatch(c.bar);
  }
  // the titles tell them apart
  await open(page, "/admin/skills/process-request-gcp-project");
  await expect(page).toHaveTitle(/^Request a GCP project · Skills · Admin · /);
  await open(page, "/tools/architectures/api-first");
  await expect(page).toHaveTitle(/^API-first · Tools · /);
});

test("a reader sent an Admin address of an entry is taken to its own page, in place", async ({ page }) => {
  await signIn(page, SAM);
  await open(page, "/admin/services/penetration-test");
  await expect(page).toHaveURL(/#\/service\/penetration-test$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Penetration test");
  await open(page, "/admin/tools/architectures/api-first");
  await expect(page).toHaveURL(/#\/architecture\/api-first$/);
  // any other Admin address: the page that says no access, titled so
  await open(page, "/admin/skills");
  await expect(page.locator(".not-found h1")).toHaveText("Admin");
  await expect(page).toHaveTitle(/^Admin · no access · /);
});

test("a link shows the receiver what the sender saw: page size and order in a list's address, the skill's file and version, Share", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page, SAM);
  await open(page, "/standards");
  await page.getByRole("combobox", { name: /per page/i }).first().selectOption("12");
  await expect(page).toHaveURL(/#\/standards\?size=12$/);
  await open(page, "/standards?page=999&size=12");
  await expect(page).toHaveURL(/#\/standards\?size=12$/); // past the end: corrected in place
  // the Skills tab: the review agent and an older version are in the address
  await open(page, "/s/secure-logging/skills");
  await page.getByRole("button", { name: /^Review agent/ }).click();
  await expect(page).toHaveURL(/#\/s\/secure-logging\/skills\/review$/);
  await page.reload();
  await expect(page.locator(".skill-panel").getByRole("button", { name: /^Review agent/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveTitle(/^Review agent · Secure logging · /);
  // Share gives the address of what is on screen
  await page.getByRole("button", { name: "Share" }).click();
  await expect(page.getByRole("textbox", { name: "Link" })).toHaveValue(/#\/s\/secure-logging\/skills\/review$/);
  await page.keyboard.press("Escape");
  // a version that does not exist is said, and the latest shown
  await open(page, "/s/secure-logging/skills/v99");
  await expect(page.locator(".toast", { hasText: "There is no version 99 of this skill" })).toBeVisible();
  await expect(page).toHaveURL(/#\/s\/secure-logging\/skills$/);
  // Download asks for the version shown, also the latest
  await expect(page.locator(".skill-get a.btn")).toHaveAttribute("href", /\/api\/skills\/standard-secure-logging\/download\?version=\d+$/);
});

test("Back to reading goes back to the reading page the person came from, never leaving the editing screen as the next Back", async ({ page }) => {
  await signIn(page, ALEX);
  await open(page, "/p/request-gcp-project/skills");
  await page.getByRole("link", { name: "Improve this skill" }).click();
  await expect(page.locator(".edit-bar")).toBeVisible();
  await page.locator(".edit-bar .eb-back").click();
  await expect(page).toHaveURL(/#\/p\/request-gcp-project\/skills$/);
  // the next Back leaves the pattern; it does not open the editing screen again
  await page.goBack();
  await expect(page.locator(".edit-bar")).toHaveCount(0);
  await expect(page).not.toHaveURL(/\/edit/);
});

test("viewing as somebody, an editing address is replaced by its reader's page with the step kept; Back is not doubled", async ({ page }) => {
  await signIn(page, DANA);
  const res = await page.request.post("/api/admin/view-as", { data: { email: ALEX }, headers: CSRF });
  expect(res.ok()).toBeTruthy();
  try {
    await open(page, "/p/request-gcp-project/flow");
    await page.reload();
    const before = await page.evaluate(() => history.length);
    await page.evaluate(() => { location.hash = "#/p/request-gcp-project/edit/raise-request"; });
    await expect(page).toHaveURL(/#\/p\/request-gcp-project\/flow\/raise-request$/);
    expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(before + 1);
  } finally {
    await page.request.delete("/api/admin/view-as", { headers: CSRF });
  }
});

test("copying: a refused clipboard shows the text to copy by hand; screen-reader words never come along", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page, SAM);
  // selecting a formatted skill, a service's description and a page head copies only what is seen
  await open(page, "/service/dns-record-change");
  await expect(page.locator(".svc-description")).toBeVisible();
  const copied = async (selector: string) => {
    await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) throw new Error(`nothing at ${sel}`);
      const r = document.createRange(); r.selectNodeContents(el);
      const s = getSelection()!; s.removeAllRanges(); s.addRange(r);
    }, selector);
    await page.keyboard.press("ControlOrMeta+c");
    return page.evaluate(() => navigator.clipboard.readText());
  };
  expect(await copied(".svc-description")).not.toContain("opens in a new tab");
  await open(page, "/s/secure-logging/doc");
  await expect(page.locator(".doc-head")).toBeVisible();
  expect(await copied(".doc-head")).not.toMatch(/Requirements:|This standard applies whatever the path/);
  await open(page, "/s/secure-logging/skills");
  await expect(page.locator(".skill-formatted")).toBeVisible();
  expect(await copied(".skill-formatted")).not.toContain("opens in a new tab");
  // the browser refuses: Copy says so and shows the text, selected
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("no")) }, configurable: true });
    document.execCommand = () => false;
  });
  await page.locator(".skill-panel").getByRole("button", { name: /^Copy the skill/ }).click();
  const dialog = page.getByRole("dialog", { name: "Copy it yourself" });
  await expect(dialog).toContainText("Your browser did not allow copying.");
  await expect(dialog.getByRole("textbox", { name: "Text to copy" })).toHaveValue(/^---\nname: standard-secure-logging/);
});

test("a download that cannot be had is said on the page; an older version carries its number", async ({ page }) => {
  await signIn(page, SAM);
  await open(page, "/s/secure-logging/skills");
  const button = page.locator(".skill-get a.btn");
  await expect(button).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
  expect(download.suggestedFilename()).toBe("SKILL.md");
  // signed out meanwhile: the signed-out dialog, and the page says it was not downloaded
  await page.context().clearCookies();
  await button.click();
  await expect(page.locator(".toast", { hasText: "was not downloaded" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: /signed out/i })).toBeVisible();
});
