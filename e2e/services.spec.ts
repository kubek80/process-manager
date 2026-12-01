import { spawnSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { ALEX, CSRF, DANA, SAM, navigate, open, openEditor, outline, pickKind, publish, readCatalog, signIn, unfold, watchErrors } from "./helpers";
// @ts-expect-error a module of the scripts, without types
import { db } from "../scripts/env.mjs";

// Services: what a team does for others on request. A place of the top bar (#/services) and a page
// of each (#/service/:id); managed in Admin › Services, the same page and draft as Teams and
// Tools, with a rich-text description; requested by a step of a process (a box). Tests that
// change something work on entries and copies of their own and remove them afterwards.

const PREFIX = "svc-demo-";
const card = (page: Page) => page.locator(".svc-card");
const detail = (page: Page) => page.locator(".cat-detail");
const sideMenu = (page: Page) => page.locator(".admin-nav");

async function login(request: APIRequestContext, email = ALEX) {
  await request.post("/auth/dev/login", { data: { email }, headers: CSRF });
}
/** Saves the lists through the API with a change, as a lists manager. */
async function changeLists(request: APIRequestContext, change: (c: Record<string, any>) => void) {
  await login(request);
  const res = await request.get("/api/catalog");
  const version = Number(res.headers()["x-document-version"]);
  const c = await res.json();
  change(c);
  return request.put(`/api/catalog?base=${version}`, { data: c, headers: CSRF });
}

test.afterEach(async ({ request }) => {
  await login(request);
  const { processes } = await (await request.get("/api/processes")).json();
  for (const p of processes.filter((x: { id: string }) => x.id.startsWith(PREFIX))) await request.delete(`/api/processes/${p.id}`, { headers: CSRF });
  const c = await readCatalog(request);
  if ((c.services ?? []).some((s: { id: string }) => s.id.startsWith(PREFIX) || s.id.startsWith("badge"))) {
    const res = await changeLists(request, (x) => { x.services = x.services.filter((s: { id: string }) => !s.id.startsWith(PREFIX) && !s.id.startsWith("badge")); });
    expect(res.ok(), await res.text()).toBeTruthy();
  }
});

test("Services is a place of the top bar: the list finds by words and by team, each service has a page", async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, SAM);
  await open(page, "/");
  await expect(page.locator("nav.nav").getByRole("link")).toHaveText(["Home", "Standards", "Services", "Patterns", "Requests", "Teams", "Tools", "Guide"]);
  await navigate(page, "Services");
  await expect(page).toHaveURL(/#\/services$/);
  await expect(page).toHaveTitle(/^Services · /);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Services");
  await expect(card(page)).toHaveCount(6);
  await expect(page.locator(".svc-count")).toHaveText("6 services");
  // each card is the app's card: the team as its head line, its name (the whole card) to its page,
  // its summary, and the request button as a target of its own
  const dns = card(page).filter({ hasText: "DNS record change" });
  await expect(dns).toHaveClass(/\bcard\b/);
  await expect(dns.locator(".card-cat")).toHaveText("Performed by DNS team");
  await expect(dns.locator(".card-link")).toHaveAttribute("href", "#/service/dns-record-change");
  expect(await dns.locator(".card-title").evaluate((e) => getComputedStyle(e).fontSize)).toBe("16px");
  expect(await dns.evaluate((e) => getComputedStyle(e).boxShadow)).not.toBe("none");
  const request = dns.getByRole("link", { name: "Request this service" });
  await expect(request).toHaveAttribute("href", "https://forms.example.com/dns/record-change");
  await expect(request).toHaveAttribute("target", "_blank");
  await expect(request).toHaveAttribute("rel", "noopener noreferrer");
  // each card's button says which service it requests and that it opens a new tab
  await expect(request).toHaveAccessibleName("Request this service: DNS record change, opens in a new tab");
  await expect(card(page).filter({ hasText: "Penetration test" }).getByRole("link", { name: "Book a penetration test" })).toBeVisible();
  // the search, in the address; words of the description count too
  await page.getByRole("searchbox", { name: "Search services" }).fill("dig +short");
  await expect(card(page)).toHaveCount(1);
  await expect(page).toHaveURL(/#\/services\?q=dig%20%2Bshort$/);
  await page.getByRole("searchbox", { name: "Search services" }).fill("");
  await page.getByLabel("Performed by", { exact: true }).selectOption({ label: "Network team (1)" });
  await expect(page).toHaveURL(/#\/services\?team=network-team$/);
  await expect(card(page)).toHaveText([/Firewall rule change/]);
  await page.reload();
  await expect(card(page)).toHaveCount(1);
  await expect(page.getByLabel("Performed by", { exact: true })).toHaveValue("network-team");
  // the chosen team shows as chosen, with its way to remove it, as on the other lists
  const chip = page.getByRole("group", { name: "Chosen filters" }).getByRole("button", { name: "Remove filter Performed by: Network team" });
  await expect(chip).toBeVisible();
  // nothing found: the app's empty state, with the way to the search
  await page.getByRole("searchbox", { name: "Search services" }).fill("zebra");
  await expect(page.locator(".list-empty").getByRole("heading", { name: "Nothing found" })).toBeVisible();
  await page.getByRole("searchbox", { name: "Search services" }).fill("");
  await chip.click();
  await expect(page).toHaveURL(/#\/services$/);
  await expect(card(page)).toHaveCount(6);

  // found by its other names too
  await open(page, "/services?q=pentest");
  await expect(card(page)).toHaveCount(1);
  await expect(card(page).locator(".card-title")).toHaveText("Penetration test");
  // the page of a service
  await open(page, "/service/dns-record-change");
  await expect(page).toHaveTitle(/^DNS record change · /);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("DNS record change");
  // its other names right under its name
  await expect(page.locator(".svc-also")).toHaveText("Also called DNS change");
  // the head of a pattern's page: the way back, the kind and who performs it in one row
  const kicker = page.locator(".doc-kicker");
  await expect(kicker.getByRole("link", { name: "All services" })).toHaveAttribute("href", "#/services");
  await expect(kicker.locator(".kind-tag.service")).toHaveText("Service");
  await expect(kicker.locator(".svc-performed")).toHaveText("Performed by DNS team");
  // then the button on a line of its own, under the summary
  const lead = await page.locator(".doc-head .lead").boundingBox(), ask = await page.locator(".svc-ask .btn").boundingBox();
  expect(ask!.y).toBeGreaterThan(lead!.y + lead!.height - 1);
  // the one main button of the view opens the request form in a new tab
  const main = page.locator(".btn.primary");
  await expect(main).toHaveCount(1);
  await expect(main).toHaveText("Request this service");
  await expect(main).toHaveAttribute("href", "https://forms.example.com/dns/record-change");
  await expect(main).toHaveAttribute("rel", "noopener noreferrer");
  // the description, shown from the allow-list
  const about = page.locator(".svc-description .rich-text");
  await expect(about.getByRole("heading", { level: 3 })).toHaveText(["What you get", "What to prepare", "How long it takes"]);
  await expect(about.locator("pre code")).toHaveText("dig +short shop.example.com");
  // used in: the published process whose step requests it, linking to the step
  const used = page.locator(".svc-used");
  await expect(used.getByRole("link", { name: "Onboard a site to Akamai" })).toBeVisible();
  await expect(used.getByRole("link", { name: "Step 9 “Request the DNS change to Akamai”" })).toHaveAttribute("href", "#/p/onboard-site-to-akamai/flow/switch-dns");
  // a reader manages nothing here
  await expect(page.getByRole("link", { name: "Edit in Admin › Services" })).toHaveCount(0);
  await expect(page.locator("nav.nav").getByRole("link", { name: "Services", exact: true })).toHaveAttribute("aria-current", "page");
  // the team's page lists what it performs
  await page.getByRole("link", { name: "DNS team" }).first().click();
  await expect(page).toHaveURL(/#\/team\/dns-team$/);
  const performs = page.locator(".group-services");
  await expect(performs.getByRole("heading", { level: 2 })).toHaveText("Services this team performs");
  await expect(performs.getByRole("link", { name: "DNS record change", exact: true })).toHaveAttribute("href", "#/service/dns-record-change");
  // the one service card of Services, without "Performed by": this is that team's page
  await expect(performs.locator("li.card.svc-card")).toHaveCount(1);
  await expect(performs.locator("li.card.svc-card .card-title")).toHaveText("DNS record change");
  await expect(performs).not.toContainText("Performed by");
  // a team without services shows no such section
  await open(page, "/team/fulfilment-team");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Fulfilment team");
  await expect(page.locator(".group-services")).toHaveCount(0);
  // a service that does not exist
  await open(page, "/service/nope");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Service not found");
  await expect(page.getByRole("link", { name: "Back to Services" })).toHaveAttribute("href", "#/services");
  // an address that asks for a service of another place goes to its page
  await open(page, "/teams/services/penetration-test");
  await expect(page).toHaveURL(/#\/service\/penetration-test$/);
  expect(errors).toEqual([]);
});

test("a lists manager adds a service in Admin › Services: its fields, the editor, a paste from Word, one draft with Teams and Tools", async ({ page, context }) => {
  test.setTimeout(90_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page, ALEX);
  await open(page, "/service/dns-record-change");
  await page.getByRole("link", { name: "Edit in Admin › Services" }).click();
  await expect(page).toHaveURL(/#\/admin\/services\/dns-record-change$/);
  await expect(sideMenu(page).getByRole("link")).toHaveText(["Teams", "Tools", "Services", "Skills", "Health"]);
  await expect(page.locator(".admin-main > header.admin-head h1")).toHaveText("Services");
  // one list: no row of tabs
  await expect(page.locator(".cat-kinds-groups")).toHaveCount(0);
  await expect(detail(page).locator('[data-field="name"]')).toHaveValue("DNS record change");
  await expect(detail(page).getByRole("heading", { name: "Used by 1 pattern" })).toBeVisible();
  await expect(detail(page).locator(".cat-danger .btn.danger", { hasText: "Remove this service" })).toHaveAttribute("aria-disabled", "true");
  // its other names, right under its name
  await expect(detail(page).locator('[data-field="alsoCalled"]')).toHaveValue("DNS change");

  // a new one: what is missing is to fix, by name
  await page.getByRole("button", { name: "New service" }).click();
  await page.getByLabel("Name").fill("Badge request");
  await page.getByRole("button", { name: "Add service" }).click();
  const checker = page.locator(".cat-issues");
  await expect(checker).toContainText("Choose the team that performs the service “Badge request”.");
  await expect(checker).toContainText("Give the request form of the service “Badge request”: the link where people request it.");
  // a missing team is marked on "Performed by" and the keyboard lands there, never on the name
  await checker.getByRole("button", { name: /Choose the team that performs/ }).click();
  await expect(detail(page).getByLabel("Performed by")).toBeFocused();
  await expect(detail(page).getByLabel("Performed by")).toHaveAttribute("aria-invalid", "true");
  await expect(detail(page).locator('[data-field="name"]')).not.toHaveAttribute("aria-invalid", "true");
  await checker.getByRole("button", { name: /Give the request form/ }).click();
  await expect(detail(page).getByLabel("Request form")).toBeFocused();
  // what readers would miss is suggested at its field, never to fix
  await expect(detail(page).locator(".field-suggestion")).toHaveText([
    "Suggested: add a summary of “Badge request”. Readers see it on its card and in the box of a pattern.",
    "Suggested: describe “Badge request”: what people get, what to prepare, how long it takes. Start with the usual headings",
  ]);
  await expect(checker).not.toContainText("summary");
  await detail(page).getByLabel("Summary").fill("A building badge for a new joiner.");
  await expect(detail(page).locator(".field-suggestion")).toHaveCount(1);
  // an address typed without its beginning gets https:// when the field is left
  await detail(page).getByLabel("Request form").fill("forms.example.com/badge");
  await detail(page).getByLabel("Request form").blur();
  await expect(detail(page).getByLabel("Request form")).toHaveValue("https://forms.example.com/badge");
  await detail(page).getByLabel("Performed by").selectOption({ label: "Service Management" });
  await detail(page).getByLabel("Request form").fill("forms.example.com/badge");
  // while typing, the field's own mark follows at once; the list of what is to fix waits until it is left
  // (leaving it would give it https://, so the field's own line is what says it here)
  await expect(detail(page).getByLabel("Request form")).toHaveAttribute("aria-invalid", "true");
  await expect(detail(page).getByLabel("Request form")).toHaveAccessibleDescription(/The request form of the service “Badge request” is not a whole link: write it with https:\/\/ at the start\./);
  await expect(page.locator(".cat-issues", { hasText: "is not a whole link" })).toHaveCount(0);
  await detail(page).getByLabel("Request form").fill("https://forms.example.com/badge");
  // an other name belongs to one service only; what stops saving is a button on the save bar
  await detail(page).getByLabel("Also called").fill("DNS change");
  await detail(page).getByLabel("Also called").blur();
  await expect(checker).toContainText("The services “DNS record change” and “Badge request” are both also called “DNS change”: keep it on one of them.");
  await page.locator(".cat-save").getByRole("button", { name: "1 to fix" }).click();
  await expect(checker.getByRole("button").first()).toBeFocused();
  await detail(page).getByLabel("Also called").fill("");
  await expect(detail(page).getByLabel("Also called")).not.toHaveAttribute("aria-invalid", "true"); // its own mark at once
  await detail(page).getByLabel("Also called").blur(); // the list, once it is left
  await expect(checker).toHaveCount(0);

  // the description: typed with the keyboard, formatted with the buttons and shortcuts
  const area = detail(page).locator(".rich-edit-area");
  await area.click();
  await page.keyboard.type("Bring an id.");
  await page.keyboard.press("ArrowLeft");
  for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Control+b");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await detail(page).getByRole("button", { name: "Bulleted list (Ctrl+Shift+8)" }).click();
  await page.keyboard.type("a photo");
  await expect(detail(page).getByRole("button", { name: "Bulleted list (Ctrl+Shift+8)" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  // a paste from Word: styles, classes, fonts, a comment and a script go; bold, a heading and the link stay
  await page.evaluate(() => {
    const html = `<!--StartFragment--><h1 class="MsoTitle" style="color:red">How long it takes</h1><p class="MsoNormal"><span style="font-family:Calibri"><b>Two</b> days, see </span><a href="https://wiki.example.com/badge" target="_blank" onclick="x()">the page</a></p><script>window.__pasted = 1</script><img src="https://evil.example/x.png">`;
    const data = new DataTransfer();
    data.setData("text/html", html);
    data.setData("text/plain", "How long it takes\nTwo days, see the page");
    document.querySelector(".rich-edit-area")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(area.getByRole("heading", { level: 3 })).toHaveText("How long it takes");
  await expect(area.locator("a")).toHaveAttribute("href", "https://wiki.example.com/badge");
  expect(await page.evaluate(() => (window as unknown as { __pasted?: number }).__pasted)).toBeUndefined();

  // one draft: the change is still there under Teams, and Discard is offered for all of it
  await sideMenu(page).getByRole("link", { name: "Teams" }).click();
  await expect(page.locator(".cat-save-text")).toHaveText("Unsaved changes to the lists");
  await sideMenu(page).getByRole("link", { name: "Services" }).click();
  await expect(detail(page).locator('[data-field="name"]')).toHaveValue("Badge request");
  await page.locator(".cat-save").getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator(".cat-save-text")).toHaveCount(0);
  await expect(page.locator(".toast", { hasText: "Saved. Everyone sees the change on Services now." })).toBeVisible();

  const saved = (await readCatalog(page)).services.find((s: { id: string }) => s.id === "badge-request");
  expect(saved).toEqual({
    id: "badge-request", name: "Badge request", summary: "A building badge for a new joiner.", team: "service-management", form: "https://forms.example.com/badge",
    description: "<p>Bring <strong>an id</strong>.</p><ul><li><p>a photo</p></li></ul><h3>How long it takes</h3><p><strong>Two</strong> days, see <a href=\"https://wiki.example.com/badge\">the page</a></p>",
  });
  // and readers see it at once
  await open(page, "/service/badge-request");
  await expect(page.locator(".svc-description .rich-text strong").first()).toHaveText("an id");
  await expect(page.locator(".btn.primary")).toHaveText("Request this service");
});

test("the find boxes of a long chooser: under the field's label, by other name and by team, with the keyboard, the chosen ones first", async ({ page, request }) => {
  test.setTimeout(90_000);
  // more than eight services and architectures, added through the API
  const added = await changeLists(request, (c) => {
    for (let i = 1; i <= 4; i++) c.services.push({ id: `${PREFIX}find-${i}`, name: `Find demo ${i}`, team: "dns-team", form: `https://forms.example.com/find-${i}` });
    c.services.push({ id: `${PREFIX}find-pentest`, name: "Security assessment demo", alsoCalled: ["zz audit"], team: "security", form: "https://forms.example.com/assess" });
    for (let i = 1; i <= 4; i++) c.patterns.push({ id: `find-arch-${i}`, name: `Find architecture ${i}`, ...(i === 1 ? { alsoCalled: ["FAD"] } : {}) });
  });
  expect(added.ok(), await added.text()).toBeTruthy();
  const { processes } = await (await request.get("/api/processes")).json();
  const src = processes.find((p: { id: string }) => p.id === "request-github-repository");
  const id = `${PREFIX}find`;
  const step = src.steps.find((s: { actor: string }) => s.actor === "me");
  const res = await request.put(`/api/processes/${id}?base=0`, { data: { ...src, id, title: "Find box demo", status: "draft" }, headers: CSRF });
  expect(res.ok(), await res.text()).toBeTruthy();
  try {
    await signIn(page, ALEX);
    await openEditor(page, "process", id, step.id);
    await pickKind(page, "Service request");
    const fieldsPanel = page.locator(".edit-fields");
    const field = fieldsPanel.locator(".svc-field");
    // under the field's label and hint, above its list
    const order = await field.evaluate((f) => [...f.children].map((c) => (c.tagName === "SELECT" ? "select" : c.className.split(" ")[0])));
    expect(order.indexOf("field-label")).toBe(0);
    expect(order.indexOf("find-box")).toBe(1);
    expect(order.indexOf("select")).toBe(2);
    // by an other name, with the keyboard
    const find = field.getByRole("searchbox", { name: "Find a service" });
    await find.focus();
    await page.keyboard.type("zz audit");
    await expect(field.locator(".find-count")).toHaveText(/^1 of \d+$/);
    await expect(field.locator("select option:not([value=''])")).toHaveText(["Security assessment demo"]);
    await page.keyboard.press("Tab");
    await expect(field.locator("select")).toBeFocused();
    await field.locator("select").selectOption({ label: "Security assessment demo" });
    // by team: the chosen one stays first
    await find.fill("dns");
    const names = await field.locator("select option:not([value=''])").allTextContents();
    expect(names[0]).toBe("Security assessment demo");
    expect(names).toContain("Find demo 1");
    await find.press("Escape");
    await expect(find).toHaveValue("");
    // the architectures: by an other name, the chosen ones first
    await outline(page, "About");
    await unfold(page, "Architectures");
    const archFind = page.getByRole("searchbox", { name: "Find an architecture" });
    await expect(archFind).toBeVisible();
    await archFind.fill("fad");
    const chips = page.getByRole("group", { name: "Architectures" }).locator(".chip");
    await expect(chips).toHaveText(["Find architecture 1"]);
    await chips.first().click();
    await archFind.fill("");
    await expect(chips.first()).toHaveText("Find architecture 1");
  } finally {
    await request.delete(`/api/processes/${id}`, { headers: CSRF });
    const back = await changeLists(request, (c) => {
      c.services = c.services.filter((x: { id: string }) => !x.id.startsWith(`${PREFIX}find`));
      c.patterns = c.patterns.filter((x: { id: string }) => !x.id.startsWith("find-arch-"));
    });
    expect(back.ok(), await back.text()).toBeTruthy();
  }
});

test("on a phone the step's panel covers the checklist and so holds the service box with its request button, 44 px with touch", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  try {
    await signIn(page, SAM);
    await open(page, "/p/onboard-site-to-akamai/list");
    await page.locator(".step", { has: page.locator(".svc-box") }).first().locator(".step-title").first().click();
    const drawer = page.locator(".drawer");
    await expect(drawer).toBeVisible();
    const button = drawer.locator(".svc-box .svc-request");
    await expect(button).toBeVisible();
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport();
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  } finally {
    await ctx.close();
  }
});

test("a service in a pattern: chosen on the editing screen, a box on the map and in the step, listed under Used in", async ({ page, request }) => {
  test.setTimeout(90_000);
  await login(request);
  const { processes } = await (await request.get("/api/processes")).json();
  const src = processes.find((p: { id: string }) => p.id === "request-github-repository");
  const id = `${PREFIX}process`;
  const step = src.steps.find((s: { actor: string }) => s.actor === "me");
  // the step also names a tool: its block still shows the team that performs the service
  const steps = src.steps.map((s: { id: string }) => s.id === step.id ? { ...s, tool: "github" } : s);
  const res = await request.put(`/api/processes/${id}?base=0`, { data: { ...src, id, steps, title: "Service box demo", status: "active" }, headers: CSRF });
  expect(res.ok(), await res.text()).toBeTruthy();

  await signIn(page, ALEX);
  await openEditor(page, "process", id, step.id);
  await pickKind(page, "Service request");
  const fieldsPanel = page.locator(".edit-fields");
  // to fix until a service is chosen, on its own field
  await expect(fieldsPanel.locator('[data-field="service"]')).toBeVisible();
  await expect(fieldsPanel.getByText("Services are added and changed in Admin › Services.")).toBeVisible();
  await fieldsPanel.locator('[data-field="service"]').selectOption({ label: "Firewall rule change" });
  await publish(page);

  await open(page, `/p/${id}/flow`);
  const block = page.locator(`.block[data-step="${step.id}"]`);
  await expect(block.locator(".block-type")).toHaveText("Service request");
  // the team comes first, whole, before the tool and the time; screen readers hear "performed by"
  await expect(block.locator(".block-meta > span").first()).toHaveClass("meta-service");
  await expect(block.locator(".meta-service")).toHaveText("Network team");
  await expect(block.locator(".meta-tool")).toBeVisible();
  const team = block.locator(".meta-service");
  expect(await team.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBeTruthy();
  await expect(block.locator(".block-main")).toHaveAttribute("aria-label", /, Service request, performed by Network team, GitHub, 10 min/);
  await block.locator(".block-main").click();
  const box = page.locator(".drawer .svc-box");
  await expect(box.getByRole("link", { name: "Firewall rule change", exact: true })).toHaveAttribute("href", "#/service/firewall-rule-change");
  // worded as what to do: whom to ask, for what, and where to read what to prepare
  // the sub-pattern box's structure in the service's tint: label, name (the one link to its page), whom to ask, the button
  await expect(box.locator(".svc-box-head > div > span").first()).toHaveText("Service request");
  await expect(box.locator(".svc-box-ask")).toHaveText("Ask the Network team");
  await expect(box.getByRole("link")).toHaveCount(2);
  expect(await box.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe(await page.evaluate(() => { const d = document.createElement("div"); d.style.background = "var(--kind-service-bg)"; document.body.append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c; }));
  await expect(box.getByRole("link", { name: "Request this service" })).toHaveAttribute("href", "https://forms.example.com/network/firewall-rule");
  // the checklist has the same box, once also with the step's panel open beside it
  await open(page, `/p/${id}/list`);
  await expect(page.locator(".svc-box").getByRole("link", { name: "Request this service" })).toBeVisible();
  await page.locator(`#step-${step.id} .step-titles`).click();
  await expect(page.locator(".drawer")).toBeVisible();
  await expect(page.locator(".svc-box")).toHaveCount(1);
  // and the service's page lists the process
  await open(page, "/service/firewall-rule-change");
  await expect(page.locator(".svc-used").getByRole("link", { name: "Service box demo" })).toBeVisible();
  // the skill tells agents where to request it
  const skill = await (await request.get(`/api/skills/process-${id}`)).json();
  expect(skill.content).toContain("Request the service “Firewall rule change” from the team “Network team” through its request form: <https://forms.example.com/network/firewall-rule>");
});

test("a service a pattern uses, and a team that performs services, cannot be removed: the refusal says who", async ({ request }) => {
  const used = await changeLists(request, (c) => { c.services = c.services.filter((s: { id: string }) => s.id !== "dns-record-change"); });
  expect(used.status()).toBe(400);
  expect(await used.text()).toContain("“DNS record change” is still used by “Onboard a site to Akamai”");
  const team = await changeLists(request, (c) => { c.teams = c.teams.filter((t: { id: string }) => t.id !== "edge-cdn-team"); });
  expect(team.status()).toBe(400);
  expect(await team.text()).toContain("the service “CDN configuration change”");
});

test("a hostile description stored past the gate runs nothing and shows nothing forbidden", async ({ page, request }) => {
  const errors: string[] = [];
  page.on("dialog", (d) => { errors.push(`dialog: ${d.message()}`); void d.dismiss(); });
  const hostile = `<p>Hello <strong>there</strong></p><img src="x" onerror="window.__pwned=1"><script>window.__pwned=2</script>`
    + `<a href="javascript:window.__pwned=3">click</a><svg onload="window.__pwned=4"><circle r="5"/></svg><p style="color:red" onclick="window.__pwned=5" class="x" id="y">styled</p>`
    + `<iframe src="https://example.com"></iframe><noscript><p title="</noscript><img src=x onerror=window.__pwned=6>"></p></noscript><template><img src=x onerror=window.__pwned=7></template>`
    + `<math><mtext><table><mglyph><style><img src=x onerror=window.__pwned=8></style></mglyph></table></mtext></math><base href="https://evil.example/"><form action="https://evil.example"><input></form>`;
  // the server refuses it in words: the gate
  const refused = await changeLists(request, (c) => { c.services.find((s: { id: string }) => s.id === "cloud-project-support").description = hostile; });
  expect(refused.status()).toBe(400);
  expect(await refused.text()).toContain("The description of the service “Cloud project support” contains");
  // past the gate, straight into the database, as an older or broken installation might hold it
  const c = await readCatalog(request);
  const at = c.services.findIndex((s: { id: string }) => s.id === "cloud-project-support");
  const before = c.services[at].description;
  const sql = (text: string) => {
    const r = spawnSync("psql", [db("pm_e2e").replace("?sslmode=disable", ""), "-q", "-v", "ON_ERROR_STOP=1", "-v", `d=${text}`, "-f", "-"], {
      input: `update documents set body = jsonb_set(body::jsonb, '{services,${at},description}', to_jsonb(:'d'::text))::json where kind = 'catalog';\n`, encoding: "utf8",
    });
    expect(r.status, r.stderr).toBe(0);
  };
  sql(hostile);
  try {
    await signIn(page, SAM);
    await open(page, "/service/cloud-project-support");
    const shown = page.locator(".svc-description .rich-text");
    await expect(shown.locator("strong")).toHaveText("there");
    await expect(shown).toContainText("styled");
    const markup = await shown.innerHTML();
    for (const bad of ["<script", "<img", "<svg", "<iframe", "<style", "<math", "<base", "<form", "<input", "<template", "<noscript", "onerror", "onclick", "onload", "javascript:", "style=", "class=", "id="]) {
      expect(markup, bad).not.toContain(bad);
    }
    // the link to javascript: is its words only
    await expect(shown.getByRole("link")).toHaveCount(0);
    await expect(shown).toContainText("click");
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    expect(errors).toEqual([]);
    // nothing outside the page's own host was asked for
    await expect(page.locator("base")).toHaveCount(0);
  } finally {
    sql(before);
  }
});

test("an installation without services: the place is calm and says where to add one", async ({ page }) => {
  // the lists as an installation without the key has them (the sample's own services are in use)
  await page.route("**/api/catalog", async (route) => {
    const r = await route.fetch();
    const { services: _gone, ...rest } = await r.json();
    void _gone;
    await route.fulfill({ response: r, json: rest });
  });
  await signIn(page, DANA);
  await open(page, "/services");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Services");
  await expect(page.locator(".svc-empty")).toContainText("No services are listed yet.");
  await expect(page.locator(".svc-empty").getByRole("link", { name: "Admin › Services" })).toHaveAttribute("href", "#/admin/services");
  await expect(page.locator(".svc-bar")).toHaveCount(0);
  await signIn(page, SAM);
  await open(page, "/services");
  // one sentence of what a service is and who adds them, for a reader too
  await expect(page.locator(".svc-empty")).toHaveText("No services are listed yet. A service is work another team does for you when you ask, through its request form; the people who manage the lists add them.");
  // Home and the search promise no services
  await open(page, "/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Find a standard or a pattern");
  await expect(page.getByRole("searchbox", { name: "Search standards and patterns" })).toBeVisible();
});

test("the editor: white space kept as typed, its own Undo never reaches back past the page's, no Ctrl+Alt shortcut, one Tab stop for its toolbar", async ({ page }) => {
  test.setTimeout(90_000);
  const warnings: string[] = [];
  page.on("console", (m) => { if (m.type() === "warning" || m.type() === "error") warnings.push(m.text()); });
  await signIn(page, ALEX);
  await open(page, "/admin/services/dns-record-change");
  // one sentence at the top: the place's lead, not the list's words again
  await expect(page.locator(".admin-main > header.admin-head .lead")).toHaveText(/^What teams do for others on request/);
  await expect(page.locator(".cat-blurb")).toHaveText("");
  const area = detail(page).locator(".rich-edit-area");
  await expect(area).toBeVisible();
  // the toolbar: nothing looks pressed while the editor does not have the keyboard
  const tools = detail(page).getByRole("toolbar", { name: "Formatting" });
  await expect(tools.locator('[aria-pressed="true"]')).toHaveCount(0);
  // one Tab stop, the arrows and Home / End inside it, the text next
  await detail(page).getByLabel("Words of the button").focus();
  await page.keyboard.press("Tab");
  await expect(tools.getByRole("button", { name: /^Bold/ })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(tools.getByRole("button", { name: /^Italic/ })).toBeFocused();
  await page.keyboard.press("End");
  await expect(tools.getByRole("button", { name: /^Link/ })).toBeFocused(); // Undo and Redo cannot be pressed yet
  await page.keyboard.press("Home");
  await expect(tools.getByRole("button", { name: /^Bold/ })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(area).toBeFocused();
  await expect(tools.getByRole("button", { name: /^Link/ })).toHaveAttribute("aria-expanded", "false");
  await expect(tools.getByRole("button", { name: /^Link/ })).not.toHaveAttribute("aria-pressed", /.*/);
  // no shortcut with Ctrl and Alt (AltGr on Windows types characters with it)
  await area.locator("p").last().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("end  two");
  const before = await area.innerHTML();
  for (const k of ["Control+Alt+c", "Control+Alt+3", "Control+Alt+4", "Control+Alt+0"]) await page.keyboard.press(k);
  expect(await area.innerHTML()).toBe(before);
  // the page's Undo takes it all back; then the editor's own Undo has nothing to bring back
  const save = page.locator(".cat-save");
  await expect(page.locator(".cat-save-text")).toHaveText("Unsaved changes to the lists");
  for (let i = 0; i < 10 && await page.locator(".cat-save-text").count(); i++) await save.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".cat-save-text")).toHaveCount(0);
  await expect(area).not.toContainText("end");
  await expect(tools.getByRole("button", { name: /^Undo/ })).toBeDisabled();
  await area.click();
  await page.keyboard.press("Control+z");
  await expect(area).not.toContainText("end");
  await expect(page.locator(".cat-save-text")).toHaveCount(0);
  // typed white space is stored as typed: no non-breaking spaces
  await area.locator("p").last().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("end  two");
  await save.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator(".cat-save-text")).toHaveCount(0);
  const stored = (await readCatalog(page)).services.find((s: { id: string }) => s.id === "dns-record-change").description as string;
  expect(stored).toContain("<p>end  two</p>");
  expect(stored).not.toContain(" ");
  expect(stored).not.toContain("&nbsp;");
  expect(warnings.filter((w) => /ProseMirror|white-space/i.test(w))).toEqual([]);
  // put the sample back
  const res = await changeLists(page.request, (c) => { const s = c.services.find((x: { id: string }) => x.id === "dns-record-change"); s.description = stored.replace("<p>end  two</p>", ""); });
  expect(res.ok(), await res.text()).toBeTruthy();
});

test("the editor keeps the word after three backticks, offers Remove the link whenever the cursor is in one, and draws one focus ring", async ({ page }) => {
  await signIn(page, ALEX);
  await open(page, "/admin/services/dns-record-change");
  const area = detail(page).locator(".rich-edit-area");
  const tools = detail(page).getByRole("toolbar", { name: "Formatting" });
  await area.locator("p").last().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  const pres = await area.locator("pre").count(); // the sample's own code blocks
  // the word after the backticks is text, never a language swallowed
  await page.keyboard.type("```npm install");
  await expect(area.locator("pre")).toHaveCount(pres);
  await expect(area).toContainText("```npm install");
  await page.keyboard.press("Enter");
  await page.keyboard.type("``` ");
  await expect(area.locator("pre")).toHaveCount(pres + 1);
  await page.keyboard.type("go build");
  await expect(area.locator("pre").last()).toHaveText("go build");
  // one ring: around the editor while its text has the keyboard, only the button's own on a button
  const ring = () => page.locator(".rich-editor").evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(await ring()).toBe("solid");
  expect(await area.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("none");
  await tools.getByRole("button", { name: /^Bold/ }).focus();
  expect(await ring()).toBe("none");
  // a link: with the cursor just after its last letter, the box still offers to remove it
  await area.locator("p").last().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("the form");
  await page.keyboard.press("Shift+Home");
  await tools.getByRole("button", { name: /^Link/ }).click();
  await page.getByLabel("Address of the link").fill("https://example.com/form");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(area.locator("a")).toHaveText("the form");
  await area.locator("a").click();
  await page.keyboard.press("End");
  await tools.getByRole("button", { name: /^Link/ }).click();
  await expect(page.getByLabel("Address of the link")).toHaveValue("https://example.com/form");
  await page.getByRole("button", { name: "Remove the link" }).click();
  await expect(area.locator("a")).toHaveCount(0);
  await expect(area).toContainText("the form");
  // nothing is saved: the page's Discard puts the sample back
  await page.locator(".cat-save").getByRole("button", { name: /^Discard/ }).click();
});

test("the New box of a unique-name list says a name is taken while it is typed, and Add says why it cannot be pressed", async ({ page }) => {
  await signIn(page, ALEX);
  await open(page, "/admin/services/dns-record-change");
  await page.getByRole("button", { name: "New service" }).click();
  const name = page.locator(".cat-new").getByLabel("Name");
  await name.fill("dns RECORD change ");
  const why = "There is already a service called “DNS record change”. Give this one another name.";
  await expect(page.locator("#cat-new-taken")).toHaveText(why);
  await expect(name).toHaveAttribute("aria-invalid", "true");
  const addButton = page.getByRole("button", { name: "Add service" });
  await expect(addButton).toHaveAttribute("aria-disabled", "true");
  await expect(addButton).toHaveAccessibleDescription(why);
  await addButton.click({ force: true }); // pressed all the same: nothing happens
  await expect(page.locator(".cat-new")).toBeVisible(); // nothing added
  await name.fill("DNS record change, urgent");
  await expect(page.locator("#cat-new-taken")).toHaveCount(0);
  await expect(addButton).not.toHaveAttribute("aria-disabled", /.*/);
});

test("two people change the lists at once: the conflict says what each changed and Keep both saves both", async ({ page, request }) => {
  await signIn(page, ALEX);
  await open(page, "/admin/services/dns-record-change");
  // mine: the summary of one service
  const summary = detail(page).locator('[data-field="summary"]');
  const was = await summary.inputValue();
  await summary.fill(`${was} Mine.`);
  // theirs, meanwhile: another service's other names, saved by another writer that puts the keys
  // of every entry in another order (as an import, a seed or a group's page does): that is no change
  const theirs = await changeLists(request, (c) => {
    const s = c.services.find((x: { id: string }) => x.id !== "dns-record-change");
    s.alsoCalled = [...(s.alsoCalled ?? []), "Theirs too"];
    for (const [k, v] of Object.entries(c)) {
      if (Array.isArray(v)) c[k] = v.map((e) => (e && typeof e === "object" ? Object.fromEntries(Object.entries(e).reverse()) : e));
    }
  });
  expect(theirs.ok(), await theirs.text()).toBeTruthy();
  const other = (await readCatalog(request)).services.find((x: { alsoCalled?: string[] }) => x.alsoCalled?.includes("Theirs too"));
  try {
  await page.locator(".cat-save").getByRole("button", { name: "Save changes" }).click();
  const dialog = page.getByRole("dialog", { name: /(saved first|saved in another window first)$/ });
  // only the real changes, one on each side, by name
  await expect(dialog.locator("ul.change-list").first().locator("li")).toHaveText([`${other.name} (service) changed`]);
  await expect(dialog.locator("ul.change-list").nth(1).locator("li")).toHaveText(["DNS record change (service) changed"]);
  await expect(dialog).toContainText("You changed different entries");
  await dialog.getByRole("button", { name: "Keep both" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".cat-save-text")).toHaveCount(0);
  const now = await readCatalog(request);
  expect(now.services.find((x: { id: string }) => x.id === "dns-record-change").summary).toBe(`${was} Mine.`);
  expect(now.services.find((x: { id: string }) => x.id === other.id).alsoCalled).toContain("Theirs too");
  } finally {
  // put the sample back
  const back = await changeLists(request, (c) => {
    c.services.find((x: { id: string }) => x.id === "dns-record-change").summary = was;
    const o = c.services.find((x: { id: string }) => x.id === other.id);
    o.alsoCalled = o.alsoCalled.filter((n: string) => n !== "Theirs too");
    if (!o.alsoCalled.length) delete o.alsoCalled;
  });
  expect(back.ok(), await back.text()).toBeTruthy();
  }
});

test("Admin › Teams names the services a team performs, each leading to it under Services; an unknown team leaves the list's address", async ({ page }) => {
  await signIn(page, ALEX);
  await open(page, "/admin/teams/teams/network-team");
  const usage = detail(page).locator(".cat-usage");
  await expect(usage.getByRole("heading")).toHaveText(["Used by no pattern or standard", "Performs 1 service"]);
  await usage.getByRole("button", { name: /Firewall rule change/ }).click();
  // the address follows the entry shown
  await expect(page).toHaveURL(/#\/admin\/services\/firewall-rule-change$/);
  await expect(page.locator(".admin-main > header.admin-head h1")).toHaveText("Services");
  await expect(detail(page).locator('[data-field="name"]')).toHaveValue("Firewall rule change");
  // a team in the address that performs no service is dropped, as every filter drops what is gone
  await open(page, "/services?q=dns&team=nobody");
  await expect(page).toHaveURL(/#\/services\?q=dns$/);
  await expect(card(page)).toHaveCount(1);
  // the plural with an entry is that service's page
  await open(page, "/services/dns-record-change");
  await expect(page).toHaveURL(/#\/service\/dns-record-change$/);
});

test("a service's empty description offers the usual headings, not filled in; Performed by is in order and the page is one link away", async ({ page }) => {
  await signIn(page, ALEX);
  await open(page, "/admin/services/dns-record-change");
  await expect(detail(page).getByRole("link", { name: "See it as readers do" })).toHaveAttribute("href", "#/service/dns-record-change");
  await expect(detail(page).getByLabel("Words of the button").locator("xpath=ancestor::*[contains(@class,'field')][1]")).toContainText("If left empty, the button says “Request this service”.");
  await page.getByRole("button", { name: "New service" }).click();
  await page.getByLabel("Name").fill("Badge request");
  await page.getByRole("button", { name: "Add service" }).click();
  const area = detail(page).locator(".rich-edit-area");
  await expect(area).toHaveText("");
  await detail(page).getByRole("button", { name: "Start with the usual headings" }).click();
  await expect(area.getByRole("heading", { level: 3 })).toHaveText(["What you get", "What to prepare", "How long it takes"]);
  // the count follows at once, and each empty paragraph says quietly what goes there
  await expect(detail(page).locator(".rich-count")).not.toContainText(/^0 of/);
  await expect(area.locator("p.is-empty").first()).toHaveAttribute("data-placeholder", "What people get when it is done…");
  await expect(detail(page).getByRole("button", { name: "Start with the usual headings" })).toHaveCount(0);
  await page.locator(".cat-save").getByRole("button", { name: "Discard" }).click();
});

test("a team that performs a service and looks after nothing leads its page with it; a never-published draft counts as a draft", async ({ page, request }) => {
  await signIn(page, SAM);
  await open(page, "/team/dns-team");
  const lead = page.locator(".group-services.leads");
  await expect(lead.getByRole("link", { name: "DNS record change", exact: true })).toBeVisible();
  await expect(lead.getByRole("link", { name: /^Request this service/ })).toHaveAttribute("href", "https://forms.example.com/dns/record-change");
  await expect(page.locator(".group-reach")).toContainText("Through its service: DNS record change.");
  // above "What this team looks after"
  const services = (await lead.boundingBox())!, docs = (await page.locator(".group-docs").boundingBox())!;
  expect(services.y).toBeLessThan(docs.y);

  // a pattern never published that requests a service: under Used by as a draft, marked, not as a pattern
  await login(request, ALEX);
  const { processes } = await (await request.get("/api/processes")).json();
  const gcp = processes.find((p: { id: string }) => p.id === "request-gcp-project");
  const draft = { ...gcp, id: `${PREFIX}never`, title: "Never published demo", status: "draft", steps: gcp.steps.map((s: Record<string, unknown>, i: number) => (i === 0 ? { ...s, type: "service", service: "penetration-test" } : s)) };
  const put = await request.put(`/api/processes/${draft.id}?base=0`, { data: draft, headers: CSRF });
  expect(put.ok(), await put.text()).toBeTruthy();
  await signIn(page, ALEX);
  await open(page, "/admin/services/penetration-test");
  await expect(detail(page).getByRole("heading", { name: "Used by 1 draft" })).toBeVisible();
  const row = detail(page).locator(".cat-usage li", { hasText: "Never published demo" });
  await expect(row.locator(".cat-not-published")).toHaveText("never published");
  await expect(page.locator(".cat-item.on .cat-uses")).toHaveText("1");
});

test("a working draft keeps the service it requests: the panel says so before a save, the server refuses by name, and no \"removed\" stays beside the refusal", async ({ page, request }) => {
  test.setTimeout(90_000);
  await login(request);
  // unpublished changes to Akamai request another service
  const got = await request.get("/api/processes");
  const akamai = (await got.json()).processes.find((p: { id: string }) => p.id === "onboard-site-to-akamai");
  const body = JSON.parse(JSON.stringify(akamai).replace('"service":"dns-record-change"', '"service":"firewall-rule-change"'));
  const started = await request.put(`/api/processes/onboard-site-to-akamai/draft?rev=0`, { data: body, headers: CSRF });
  expect(started.ok(), await started.text()).toBeTruthy();
  try {
    await signIn(page, ALEX);
    await open(page, "/admin/services/firewall-rule-change");
    await expect(detail(page).getByRole("heading", { name: "Used by 1 draft" })).toBeVisible();
    // a row like any other, marked as not published, opening the draft on the editing screen
    const row = detail(page).locator(".cat-usage li", { hasText: "Onboard a site to Akamai" });
    await expect(row.locator(".cat-not-published")).toHaveText("unpublished changes");
    await expect(row.getByRole("link")).toHaveAttribute("href", "#/p/onboard-site-to-akamai/edit");
    const pad = await row.getByRole("link").evaluate((e) => getComputedStyle(e).paddingLeft);
    expect(parseFloat(pad)).toBeGreaterThanOrEqual(10);
    // the count in the list counts it too
    await expect(page.locator(".cat-item.on .cat-uses")).toHaveText("1");
    await expect(detail(page).locator(".cat-danger .btn.danger", { hasText: "Remove this service" })).toHaveAttribute("aria-disabled", "true");
    // a save that removes it anyway is refused, naming it by its name
    const res = await changeLists(request, (c) => { c.services = c.services.filter((s: { id: string }) => s.id !== "firewall-rule-change"); });
    expect(res.status()).toBe(400);
    expect((await res.json()).error).toBe("cannot remove what is still in use: “Firewall rule change” is still used by the unpublished changes to “Onboard a site to Akamai”. Change those first.");
  } finally {
    const d = await (await request.get("/api/processes/onboard-site-to-akamai/draft")).json();
    await request.delete(`/api/processes/onboard-site-to-akamai/draft?rev=${d.revision}`, { headers: CSRF });
  }
});

test("a refused save of the lists takes back its \"removed\" message", async ({ page, request }) => {
  await signIn(page, ALEX);
  await open(page, "/admin/services/cloud-project-support");
  await detail(page).locator(".cat-danger .btn.danger", { hasText: "Remove this service" }).click();
  await expect(page.locator(".toast", { hasText: "Cloud project support removed" })).toBeVisible();
  // meanwhile a pattern starts requesting it
  await login(request);
  const { processes } = await (await request.get("/api/processes")).json();
  const gcp = processes.find((p: { id: string }) => p.id === "request-gcp-project");
  const copy = { ...gcp, id: `${PREFIX}uses-support`, title: "Service demo using support", steps: gcp.steps.map((s: Record<string, unknown>, i: number) => (i === 0 ? { ...s, type: "service", service: "cloud-project-support" } : s)) };
  const put = await request.put(`/api/processes/${copy.id}?base=0`, { data: copy, headers: CSRF });
  expect(put.ok(), await put.text()).toBeTruthy();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator(".toast", { hasText: "The lists could not be saved." })).toContainText("“Cloud project support” is still used by “Service demo using support”");
  await expect(page.locator(".toast", { hasText: "Cloud project support removed" })).toHaveCount(0);
});

test("while viewing as somebody else, the fields of a service and its editor take nothing, and say why", async ({ page }) => {
  await signIn(page, DANA);
  await open(page, "/admin/access");
  expect((await page.request.post("/api/admin/view-as", { data: { email: ALEX }, headers: CSRF })).ok()).toBeTruthy();
  try {
    await open(page, "/admin/services/penetration-test");
    await page.reload();
    await expect(detail(page).locator('[data-field="name"]')).toBeDisabled();
    await expect(detail(page).getByLabel("Summary")).toBeDisabled();
    await expect(detail(page).locator(".cat-viewonly")).toContainText("viewing the portal as");
    await expect(detail(page).locator(".rich-edit-area")).toHaveAttribute("contenteditable", "false");
    await expect(detail(page).getByRole("button", { name: /^Bold/ })).toBeDisabled();
    await expect(page.getByRole("button", { name: "New service" })).toBeDisabled();
  } finally {
    await page.request.delete("/api/admin/view-as", { headers: CSRF });
  }
});

test("the step editor asks for the kind first, then the service; a team's Owner is told who changes its services", async ({ page }) => {
  await signIn(page, ALEX);
  await openEditor(page, "process", "onboard-site-to-akamai", "switch-dns");
  const labels = await page.locator(".edit-fields .step-core .field-label").allTextContents();
  const kind = labels.findIndex((l) => l.startsWith("Kind of step")), service = labels.findIndex((l) => l.startsWith("Service"));
  expect(kind).toBeGreaterThanOrEqual(0);
  expect(service).toBeGreaterThan(kind);
  // Casey owns the Cloud Platform team, which performs a service, and cannot change the lists
  await signIn(page, "casey@example.com");
  await open(page, "/service/cloud-project-support");
  await expect(page.locator(".svc-changed-by")).toContainText("only people who manage the lists can change it");
  await open(page, "/team/cloud-platform-team");
  await expect(page.locator(".svc-changed-by")).toContainText("only people who manage the lists can change them");
  // somebody who owns no team that performs it is not told
  await signIn(page, SAM);
  await open(page, "/service/cloud-project-support");
  await expect(page.locator(".svc-changed-by")).toHaveCount(0);
});
