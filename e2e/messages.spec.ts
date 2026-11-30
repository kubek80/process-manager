import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { ALEX, CSRF, DANA, SAM, open, openEditor, putWorkingDraft, signIn } from "./helpers";

// Rule 5: one message per action, every failure said, the keyboard stays. A newer message of the
// same action replaces the older one; a second press that fails the same way is said again; a
// message's parts read as sentences ("could not be saved. Could not reach…", never ". ."); after a
// failed Publish the keyboard is still on Publish; a whole-page load error is the problem alert
// (icon beside its title, Try again under it), said and given the keyboard; a page whose code comes
// late still gets the keyboard on its heading.

const ID = "messages-demo";

async function as(request: APIRequestContext, email: string) {
  await request.post("/auth/dev/login", { data: { email }, headers: CSRF });
}

test.beforeAll(async ({ request }) => {
  await as(request, DANA);
  const { standards } = await (await request.get("/api/standards")).json();
  const src = standards.find((s: { id: string }) => s.id === "secure-logging");
  const res = await request.put(`/api/standards/${ID}?base=0`, { data: { ...src, id: ID, title: "Messages demo", status: "active" }, headers: CSRF });
  expect(res.ok(), await res.text()).toBeTruthy();
});
test.afterAll(async ({ request }) => {
  await as(request, DANA);
  await request.delete(`/api/standards/${ID}`, { headers: CSRF });
});

/** Every text the assertive region is given, in order. */
async function listen(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { said: string[] };
    w.said = [];
    const region = document.getElementById("announce-assertive")!;
    new MutationObserver(() => { if (region.textContent) w.said.push(region.textContent); }).observe(region, { childList: true, characterData: true, subtree: true });
  });
}
const said = (page: Page) => page.evaluate(() => (window as unknown as { said: string[] }).said);

test("a failed Publish and a good one leave only “Published”; after the failure the keyboard is still on Publish; no “. .”", async ({ page }) => {
  await signIn(page, DANA);
  const { standards } = await (await page.request.get("/api/standards")).json();
  const doc = standards.find((s: { id: string }) => s.id === ID);
  expect((await putWorkingDraft(page, "standard", ID, { ...doc, summary: "Changed for the messages." })).ok()).toBeTruthy();
  await openEditor(page, "standard", ID);
  await listen(page);
  await page.route("**/api/standards/*/publish*", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "The database did not answer." }) }));
  await page.locator(".edit-bar").getByRole("button", { name: "Publish…" }).click();
  const dialog = page.getByRole("dialog", { name: /^Publish/ });
  const button = dialog.getByRole("button", { name: "Publish", exact: true });
  await button.click();
  await expect(page.locator(".toast", { hasText: "The changes could not be published." })).toHaveCount(1);
  await expect(button).toBeFocused();
  // the same failure again: said again, and still one message
  await button.click();
  await expect.poll(async () => (await said(page)).filter((t) => t.startsWith("The changes could not be published.")).length).toBe(2);
  await expect(page.locator(".toast", { hasText: "The changes could not be published." })).toHaveCount(1);
  for (const t of await said(page)) expect(t).not.toMatch(/\.\s*\./);
  await page.unroute("**/api/standards/*/publish*");
  await button.click();
  await expect(page.locator(".toast", { hasText: /^Published/ })).toHaveCount(1);
  await expect(page.locator(".toast", { hasText: "could not be published" })).toHaveCount(0);
});

test("the lists that cannot be saved: one message however often Save is pressed, each press said", async ({ page }) => {
  await signIn(page, ALEX);
  await open(page, "/admin/services/dns-record-change");
  await listen(page);
  await page.getByRole("textbox", { name: /^Summary/ }).fill("A changed summary of the DNS record change.");
  await page.route("**/api/catalog?*", (route) => (route.request().method() === "PUT" ? route.abort("internetdisconnected") : route.continue()));
  const save = page.locator(".cat-save").getByRole("button", { name: "Save changes" });
  await save.click();
  await expect(page.locator(".toast", { hasText: "The lists could not be saved." })).toHaveCount(1);
  await save.click();
  await expect.poll(async () => (await said(page)).filter((t) => t.startsWith("The lists could not be saved.")).length).toBe(2);
  await expect(page.locator(".toast", { hasText: "The lists could not be saved." })).toHaveCount(1);
  for (const t of await said(page)) expect(t).not.toMatch(/\.\s*\./);
  await page.unroute("**/api/catalog?*");
  await page.getByRole("textbox", { name: /^Summary/ }).fill("A new, changed or removed record in the company's DNS zones, such as a CNAME for a site or a TXT record for a check.");
});

test("a page that cannot load its content: the problem alert, said and given the keyboard", async ({ page }) => {
  await signIn(page, DANA);
  await page.route("**/api/standards", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "The database did not answer." }) }));
  await page.goto("/#/standards");
  const alert = page.locator(".load-error");
  await expect(alert.locator(".alert-title")).toHaveText("The content could not be loaded.");
  // the icon beside the title, Try again under the description
  const icon = await alert.locator(".alert-icon").boundingBox(), title = await alert.locator(".alert-title").boundingBox(), retry = await alert.getByRole("button", { name: "Try again" }).boundingBox();
  expect(icon!.x + icon!.width).toBeLessThanOrEqual(title!.x);
  expect(Math.abs(icon!.y - title!.y)).toBeLessThan(12);
  expect(retry!.y).toBeGreaterThan(title!.y + title!.height - 1);
  await expect(page.locator(".load-error-place")).toBeFocused();
  await expect(page.locator("#announce-assertive")).toContainText("The content could not be loaded.");
});

test("a page whose code comes late still gets the keyboard on its heading", async ({ page }) => {
  await signIn(page, SAM);
  await open(page, "/standards");
  await page.route(/\/GuidePage-[^/]*\.js/, async (route) => { await new Promise((r) => setTimeout(r, 2500)); await route.continue(); });
  await page.locator(".topbar").getByRole("link", { name: "Guide" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "How Pattern Catalog works" })).toBeFocused({ timeout: 10_000 });
});

