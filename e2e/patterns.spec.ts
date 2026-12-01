import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  ALEX, CSRF, DANA, RILEY, SAM, editState, open, openEditor, outline, pickFilter, readCatalog, readProcess, saveDraft, signIn, unfold,
} from "./helpers";

// The architectures: a list in Admin › Tools, and on a pattern or standard a tag
// ("this is about systems built this way"). A tag hides nothing: it is a fact in the head of the
// page, a filter of the lists and the search, and words the search finds. Every test puts back
// what it changed.

const PROC = "patterns-demo-process"; // a copy of the ServiceNow pattern (tagged with none)
const NEW = "cell-based";

async function as(request: APIRequestContext, email: string) {
  expect((await request.post("/auth/dev/login", { data: { email }, headers: CSRF })).ok()).toBeTruthy();
}
/** Saves the lists through the API as an admin, changed by `change`. */
async function putLists(request: APIRequestContext, change: (c: Record<string, any>) => void) {
  await as(request, DANA);
  const res = await request.get("/api/catalog");
  const base = Number(res.headers()["x-document-version"]);
  const lists = await res.json();
  change(lists);
  return request.put(`/api/catalog?base=${base}`, { data: lists, headers: CSRF });
}
const tab = (page: Page, name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) });
const item = (page: Page, name: string) => page.locator(".cat-item", { hasText: name });
const titles = (page: Page) => page.locator(".card .card-title");
const fact = (page: Page) => page.locator(".doc-facts .fact", { has: page.locator(".sr-only", { hasText: /^Architectures?:/ }) });
const chosen = (page: Page) => page.getByRole("group", { name: "Chosen filters" });

test.afterEach(async ({ request }) => {
  await as(request, DANA);
  await request.delete(`/api/processes/${PROC}`, { headers: CSRF });
  if ((await readCatalog(request)).patterns.some((p: { id: string }) => p.id === NEW)) {
    const res = await putLists(request, (c) => { c.patterns = c.patterns.filter((p: { id: string }) => p.id !== NEW); });
    expect(res.ok(), await res.text()).toBeTruthy();
  }
});

test("a pattern is tagged on the editing screen, shows its architectures in its head, and is found by them", async ({ page, request }) => {
  test.setTimeout(90_000);
  await as(request, ALEX);
  const servicenow = (await readProcess(request, "raise-servicenow-request"))!;
  expect((await request.put(`/api/processes/${PROC}?base=0`, { data: { ...servicenow, id: PROC, title: "Architectures demo pattern" }, headers: CSRF })).ok()).toBeTruthy();

  // tagged with none: no fact about architectures
  await signIn(page, SAM);
  await open(page, `/p/${PROC}`);
  await expect(page.locator(".doc-facts")).toBeVisible();
  await expect(fact(page)).toHaveCount(0);

  await signIn(page, ALEX);
  await openEditor(page, "process", PROC);
  await outline(page, "About");
  const region = page.locator(".edit-fields").getByRole("region", { name: "Architectures" });
  await expect(page.locator(".edit-fields").getByRole("button", { name: "Architectures", exact: true })).toHaveAttribute("aria-expanded", "false");
  await expect(region.locator(".fold-summary")).toHaveText("Not tagged");
  await unfold(page, "Architectures");
  const chips = region.getByRole("group", { name: "Architectures" });
  // the architectures of the list, by name; nothing chosen
  await expect(chips.getByRole("button")).toHaveText(["API-first", "Batch and data pipelines", "Event-driven", "Microservices", "Serverless", "Static site behind a CDN"]);
  await expect(chips.locator('button[aria-pressed="true"]')).toHaveCount(0);
  await expect(region).toContainText("not tagged");
  await expect(chips.getByRole("button", { name: "Event-driven" })).toHaveAttribute("title", /^Event-driven, also called event-based or EDA: Services react to events/);
  await chips.getByRole("button", { name: "Microservices" }).click();
  await chips.getByRole("button", { name: "Event-driven" }).click();
  await expect(chips.locator('button[aria-pressed="true"]')).toHaveText(["Event-driven", "Microservices"]);
  await expect(region).toContainText("tagged with the selected architectures");
  // the preview of the head says them at once, in the order of the list
  await expect(page.locator("main.edit-middle .preview-facts")).toContainText("Event-driven, Microservices");
  await saveDraft(page);
  expect((await readProcess(page, PROC))!.patterns).toBeUndefined(); // readers still see the published one
  // the Publish list says the change in words
  await page.locator(".edit-bar").getByRole("button", { name: "Publish…" }).click();
  const dialog = page.getByRole("dialog", { name: /^Publish/ });
  await expect(dialog).toContainText("Architectures set to “Event-driven, Microservices”");
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(editState(page)).toHaveAttribute("aria-label", /^Published\./);
  expect((await readProcess(page, PROC))!.patterns).toEqual(["event-driven", "microservices"]);

  // the reader's page: one fact with both names
  await signIn(page, SAM);
  await open(page, `/p/${PROC}`);
  await expect(fact(page)).toHaveText("Architectures: Event-driven, Microservices");
  await expect(fact(page)).toHaveAttribute("title", "Architectures: Event-driven, also called event-based or EDA; Microservices, also called microservice architecture");

  // one architecture: the fact is named in the singular
  await open(page, "/p/onboard-api-to-apigee");
  await expect(fact(page)).toHaveText("Architecture: API-first");
  // the Patterns list: the filter, its counts, the chip, the address
  await open(page, "/patterns");
  await pickFilter(page, "Architecture", "Event-driven");
  await expect(page).toHaveURL(/#\/patterns\?architecture=event-driven$/);
  await expect(titles(page)).toHaveText(["Architectures demo pattern"]);
  await expect(chosen(page).getByRole("button", { name: "Remove filter Architecture: Event-driven" })).toBeVisible();
  await pickFilter(page, "Architecture", "API-first");
  await expect(page).toHaveURL(/#\/patterns\?architecture=event-driven,api-first$/);
  await expect(titles(page)).toHaveText(["Architectures demo pattern", "Onboard an API to Apigee"]);
  // the chosen value is read whole: under the long name when the two do not fit on one line
  const dd = page.locator('[data-filter="pattern"]');
  await expect(dd).toHaveClass(/\bstacked\b/);
  const value = dd.locator(".filter-dd-value");
  await expect(value).toHaveText("API-first, Event-driven");
  expect(await value.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  const [name, shown] = [(await dd.locator(".filter-dd-name").boundingBox())!, (await value.boundingBox())!];
  expect(shown.y).toBeGreaterThanOrEqual(name.y + name.height - 1);
  // a short name and value stay on one line
  await expect(page.locator('[data-filter="category"]')).not.toHaveClass(/\bstacked\b/);
  // a link carries it: the same results on a fresh page
  await open(page, "/patterns?architecture=api-first");
  await expect(titles(page)).toHaveText(["Onboard an API to Apigee"]);
  // an architecture that no longer exists is dropped from the address, and the page says so once
  await open(page, "/patterns?architecture=soa,microservices");
  await expect(page).toHaveURL(/#\/patterns\?architecture=microservices$/);
  await expect(page.locator(".alert.alert-info.list-notice")).toHaveText("A filter in this link no longer exists and was left out.");
  await expect(titles(page)).toHaveText(["Architectures demo pattern"]);
  // the search: the filter, and the words of an architecture's other names
  // (among the patterns: "EDA" is also inside the word "redaction" of a standard)
  await open(page, "/search?q=EDA&type=pattern");
  await expect(page.locator(".card .card-title")).toHaveText(["Architectures demo pattern"]);
  await open(page, "/search?architecture=static-site-cdn");
  await expect(page.locator(".card .card-title")).toHaveText(["Onboard a site to Akamai"]);
  await expect(page.locator('[data-filter="pattern"] .filter-dd-value')).toHaveText("Static site behind a CDN");
  // the Standards list has the filter too; no sample standard is tagged, so it has nothing to choose
  // and is left out, unless an address chooses it: then it stays, with the way to remove it
  await open(page, "/standards");
  await expect(page.locator(".card").first()).toBeVisible();
  await expect(page.locator('[data-filter="pattern"]')).toHaveCount(0);
  await open(page, "/standards?architecture=api-first");
  await expect(page.locator('[data-filter="pattern"] .filter-dd-value')).toHaveText("API-first");
  await expect(page.getByRole("group", { name: "Chosen filters" }).getByRole("button", { name: "Remove filter Architecture: API-first" })).toBeVisible();
});

test("Admin › Tools has Architectures: other names, a used one that cannot be removed, shown on Tools", async ({ page }) => {
  await signIn(page, ALEX);
  await open(page, "/admin/tools");
  await tab(page, "Architectures").click();
  for (const name of ["API-first", "Event-driven", "Static site behind a CDN"]) await expect(item(page, name)).toBeVisible();
  const detail = page.locator(".cat-detail");
  await item(page, "API-first").click();
  await expect(detail.locator(".eyebrow")).toHaveText("architecture");
  await expect(detail.locator('[data-field="alsoCalled"]')).toHaveValue("contract-first, API-led");
  await expect(page.locator(".cat-danger .btn.danger", { hasText: "Remove this architecture" })).toHaveAttribute("aria-disabled", "true");
  await expect(page.locator(".cat-danger")).toContainText("Still used by 1 pattern. Change those first, then it can be removed.");
  await expect(page.locator(".cat-usage")).toContainText("Onboard an API to Apigee");
  // every row is tagged with it: the heading says it once, no row repeats it
  await expect(page.locator(".cat-usage h3").first()).toHaveText("Used by 1 pattern");
  await expect(page.locator(".cat-usage")).not.toContainText("tagged with this architecture");
  // the server refuses it too, naming what uses it
  const refused = await putLists(page.request, (c) => { c.patterns = c.patterns.filter((p: { id: string }) => p.id !== "api-first"); });
  expect(refused.status()).toBe(400);
  expect((await refused.json()).error).toBe("cannot remove what is still in use: “API-first” is still used by “Onboard an API to Apigee”. Change those first.");
  // and the page says the same when it is tried there: Undo is offered by the page, the save is refused
  await signIn(page, ALEX);
  await open(page, "/admin/tools");
  await tab(page, "Architectures").click();
  await item(page, "Serverless").click();
  await expect(page.locator(".cat-danger")).toContainText("Nothing uses it, so it is safe to remove.");

  // a new one, with other names; an other name that is another architecture's is said by name
  await page.getByRole("button", { name: "New architecture" }).click();
  await page.locator(".cat-new").getByLabel("Name").fill("Cell-based");
  await page.keyboard.press("Enter");
  await expect(detail.getByRole("heading", { name: "Cell-based" })).toBeVisible();
  const also = detail.locator('[data-field="alsoCalled"]');
  await also.fill("microservices");
  await expect(also).toHaveAttribute("aria-invalid", "true"); // its own mark at once
  await also.blur(); // the list of what is to fix follows once the field is left
  const issues = page.locator("section.cat-issues").getByRole("list", { name: "What is to fix in the lists" });
  await expect(issues).toContainText("The architecture “Cell-based” is also called “microservices”, which is the name of the architecture “Microservices”: take it off “Cell-based”.");
  await expect(page.getByRole("button", { name: "Save changes" })).toHaveAttribute("aria-disabled", "true");
  await also.fill("cells, cellular");
  await detail.locator('[data-field="description"]').fill("The system is split into independent copies, each serving part of the users.");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator(".saved")).toBeVisible();
  expect((await readCatalog(page)).patterns).toContainEqual({ id: NEW, name: "Cell-based", alsoCalled: ["cells", "cellular"], description: "The system is split into independent copies, each serving part of the users." });

  // Tools shows them to everyone, with their other names
  await signIn(page, SAM);
  await open(page, "/tools");
  await tab(page, "Architectures").click();
  await item(page, "Cell-based").click();
  await expect(page.locator(".cat-detail")).toContainText(/Also called\s*cells, cellular/i);
  await expect(page.locator(".cat-detail")).toContainText(/Used by\s*nothing yet/i);
  await expect(page).toHaveURL(/#\/tools\/architectures\/cell-based$/);
});

test("with no architectures listed, readers see nothing about them; whoever manages the lists is told where to add them", async ({ page }) => {
  // the lists as an installation that never named an architecture has them: without the key
  await page.route("**/api/catalog", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const res = await route.fetch();
    const lists = await res.json();
    delete lists.patterns;
    await route.fulfill({ response: res, json: lists });
  });
  const untagged = async (p: Page) => {
    // the documents are served untagged too, as they would be
    await p.route(/\/api\/(processes|standards)$/, async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      for (const d of [...(body.processes ?? []), ...(body.standards ?? [])]) delete d.patterns;
      await route.fulfill({ response: res, json: body });
    });
  };
  await untagged(page);
  await signIn(page, SAM);
  await open(page, "/p/onboard-api-to-apigee");
  await expect(page.locator(".doc-facts")).toBeVisible();
  await expect(fact(page)).toHaveCount(0);
  await open(page, "/patterns");
  await expect(page.locator('[data-filter="category"]')).toBeVisible();
  await expect(page.locator('[data-filter="pattern"]')).toHaveCount(0);
  await open(page, "/tools");
  await expect(tab(page, "Tools")).toBeVisible();
  await expect(tab(page, "Architectures")).toHaveCount(0);

  // a practice owner who does not manage the lists: no section about architectures
  await signIn(page, RILEY);
  await openEditor(page, "standard", "secure-logging");
  await outline(page, "About");
  await expect(page.locator(".edit-fields").getByRole("button", { name: "Which path it is for", exact: true })).toBeVisible();
  await expect(page.locator(".edit-fields").getByRole("button", { name: "Architectures", exact: true })).toHaveCount(0);
  // a lists manager: told where they are added
  await signIn(page, ALEX);
  await openEditor(page, "process", "raise-servicenow-request");
  await outline(page, "About");
  await unfold(page, "Architectures");
  const none = page.locator(".edit-fields .patterns-none");
  await expect(none).toHaveText("No architectures are listed yet. Add the ones your organisation uses in Admin › Tools, under Architectures.");
  await expect(none.getByRole("link", { name: "Admin › Tools" })).toHaveAttribute("href", "#/admin/tools/architectures");
  // the link opens Admin › Tools at the architectures, the empty list to fill
  await none.getByRole("link", { name: "Admin › Tools" }).click();
  await expect(page).toHaveURL(/#\/admin\/tools\/architectures$/);
  await expect(tab(page, "Architectures")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".cat-list")).toContainText("No architectures yet.");
});

test("the list of what is to fix never moves the form: the first press after fixing a problem lands", async ({ page }) => {
  await signIn(page, ALEX);
  await open(page, "/admin/tools/architectures/serverless");
  const detail = page.locator(".cat-detail");
  const also = detail.locator('[data-field="alsoCalled"]');
  const was = await also.inputValue();
  await also.fill(was ? `${was}, microservices` : "microservices");
  await also.blur();
  await expect(page.locator("section.cat-issues")).toBeVisible();
  // fixed while the field keeps the keyboard, then one real press on a button below the list
  await also.fill(was);
  const button = page.getByRole("button", { name: "New architecture" });
  const box = (await button.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.locator(".cat-new")).toBeVisible();
  // and once the press is over, the list follows
  await expect(page.locator("section.cat-issues")).toHaveCount(0);
});
