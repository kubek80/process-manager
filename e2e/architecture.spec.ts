import { expect, test } from "@playwright/test";
import { ALEX, SAM, open, signIn } from "./helpers";

// Each architecture has a page of its own: what it is, its other names, and the patterns and
// standards tagged with it. It is a tag: nothing on it says "meant only for".

test("an architecture's page: its words, what is tagged with it, and the ways to it", async ({ page }) => {
  await signIn(page, SAM);
  // from the fact in the head of a pattern
  await open(page, "/p/onboard-api-to-apigee");
  await page.locator(".doc-facts").getByRole("link", { name: "API-first" }).click();
  await expect(page).toHaveURL(/#\/architecture\/api-first$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("API-first");
  await expect(page.locator(".group-kind")).toHaveText("Architecture");
  await expect(page.locator(".group-part").first()).toHaveText("Also called contract-first, API-led");
  // its own meaning first, then what an architecture is: a tag, never a limit
  const lead = (await page.locator(".group-lead").boundingBox())!, aside = (await page.locator(".architecture-what").boundingBox())!;
  expect(aside.y).toBeGreaterThan(lead.y);
  await expect(page.locator(".architecture-what")).toHaveText("An architecture is a way systems are built. Patterns and standards are tagged with the architectures they are about; a tag never limits where they apply.");
  await expect(page.locator(".group-docs .card-title")).toHaveText(["Onboard an API to Apigee"]);
  await expect(page.locator(".group-count")).toHaveText("1 pattern");
  await expect(page).toHaveTitle(/^API-first · /);
  await expect(page.locator("nav.nav").getByRole("link", { name: "Tools", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.locator("main")).not.toContainText(/meant only|only for/i);
  // one button to the search, filtered by it
  await expect(page.getByRole("link", { name: /tagged with it/ })).toHaveCount(0);
  await page.getByRole("link", { name: "Open in the search" }).click();
  await expect(page).toHaveURL(/#\/search\?architecture=api-first$/);
  // the way back leads to every architecture, on the readers' side
  await open(page, "/architecture/api-first");
  await expect(page.getByRole("link", { name: "All architectures" })).toHaveAttribute("href", "#/tools/architectures/api-first");
  // no "Edit" for a reader
  await open(page, "/architecture/api-first");
  await expect(page.getByRole("link", { name: "Edit in Admin › Tools" })).toHaveCount(0);
  // from Tools › Architectures
  await open(page, "/tools/architectures/event-driven");
  await page.getByRole("link", { name: "Open the page of Event-driven" }).click();
  await expect(page).toHaveURL(/#\/architecture\/event-driven$/);
  // nothing is tagged with it: no link at all, and a reader is not told how to tag (they cannot)
  await expect(page.locator(".group-empty")).toHaveText("Nothing is tagged with this architecture yet.");
  await expect(page.getByRole("link", { name: "Open in the search" })).toHaveCount(0);
});

test("an architecture's page: corrected addresses, an unknown one, and Edit for a lists manager", async ({ page }) => {
  await signIn(page, ALEX);
  await open(page, "/architectures/serverless");
  await expect(page).toHaveURL(/#\/architecture\/serverless$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Serverless");
  // a lists manager goes back to the readers' list too; Admin is the other button
  await expect(page.getByRole("link", { name: "All architectures" })).toHaveAttribute("href", "#/tools/architectures/serverless");
  await page.getByRole("link", { name: "Edit in Admin › Tools" }).click();
  await expect(page).toHaveURL(/#\/admin\/tools\/architectures\/serverless$/);
  await open(page, "/architecture/no-such-thing");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Architecture not found");
  // in the page's own layout, with the way back to every architecture
  await expect(page.getByRole("link", { name: "All architectures" })).toHaveAttribute("href", "#/tools/architectures");
});
