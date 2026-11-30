import { expect, test } from "@playwright/test";
import { ALEX, SAM, open, signIn } from "./helpers";

// The addresses say pattern and architecture: #/patterns, type=pattern, architecture=<id>,
// #/tools/architectures, #/requests?kind=pattern. A bookmark of an earlier version (#/processes, type=process,
// pattern=<id>, #/tools/patterns, the older #/catalog/… and #/admin/lists/…) still opens what it
// meant, and the address bar is put in today's words in place: one step, no new entry in the history.

test("an old bookmark of each kind opens what it meant, under today's address", async ({ page }) => {
  await signIn(page, SAM);
  for (const [old, now] of [
    ["/processes", /#\/patterns$/],
    ["/processes?category=cloud&sort=newest", /#\/patterns\?category=cloud&sort=newest$/],
    ["/processes?pattern=api-first", /#\/patterns\?architecture=api-first$/],
    ["/standards?pattern=event-driven", /#\/standards\?architecture=event-driven$/],
    ["/search?q=gcp&type=process", /#\/search\?q=gcp&type=pattern$/],
    ["/search?pattern=static-site-cdn", /#\/search\?architecture=static-site-cdn$/],
    ["/tools/patterns/event-driven", /#\/tools\/architectures\/event-driven$/],
    ["/catalog/patterns/event-driven", /#\/tools\/architectures\/event-driven$/],
    ["/requests?state=all&kind=process", /#\/requests\?state=all&kind=pattern$/],
  ] as const) {
    await open(page, old);
    await expect(page, old).toHaveURL(now);
  }
  // what they show: the list of patterns filtered by the architecture, the search narrowed to patterns
  await open(page, "/processes?pattern=api-first");
  await expect(page.getByRole("heading", { name: "Patterns", level: 1 })).toBeVisible();
  await expect(page.locator(".card .card-title")).toHaveText(["Onboard an API to Apigee"]);
  await expect(page.locator('[data-filter="pattern"] .filter-dd-value')).toHaveText("API-first");
  await open(page, "/search?q=gcp&type=process");
  await expect(page.getByRole("radiogroup", { name: "Show" }).getByRole("radio", { name: /^Patterns,/ })).toHaveAttribute("aria-checked", "true");
  await open(page, "/tools/patterns/event-driven");
  await expect(page.locator(".cat-detail").getByRole("heading", { level: 2 })).toHaveText("Event-driven");
  // a reader's page keeps its address
  await open(page, "/p/request-gcp-project/flow");
  await expect(page).toHaveURL(/#\/p\/request-gcp-project\/flow$/);
});

test("the corrected address replaces the old one: Back leaves it, never returns to it", async ({ page }) => {
  await signIn(page, SAM);
  await open(page, "/");
  await expect(page.getByRole("heading", { name: "Find a standard, a service or a pattern" })).toBeVisible();
  await open(page, "/processes?pattern=api-first");
  await expect(page).toHaveURL(/#\/patterns\?architecture=api-first$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/$/);
});

test("Admin's old addresses of the architectures open the list in Admin › Tools", async ({ page }) => {
  await signIn(page, ALEX);
  for (const old of ["/admin/tools/patterns/event-driven", "/admin/lists/patterns/event-driven"]) {
    await open(page, old);
    await expect(page, old).toHaveURL(/#\/admin\/tools\/architectures\/event-driven$/);
    await expect(page.locator(".cat-detail [data-field=\"name\"]")).toHaveValue("Event-driven");
  }
});

test("new links use today's words; an order chosen before the change is still the person's", async ({ page }) => {
  await signIn(page, SAM);
  // the order is kept under the same key as before
  await page.addInitScript((email) => { try { localStorage.setItem(`pm:sort:processes:${email}`, "updated"); } catch { /* ignore */ } }, SAM);
  await open(page, "/");
  await page.locator("nav.nav").getByRole("link", { name: "Patterns", exact: true }).click();
  await expect(page).toHaveURL(/#\/patterns$/);
  await expect(page.getByRole("combobox", { name: "Sort by" }).first()).toHaveValue("updated");
});
