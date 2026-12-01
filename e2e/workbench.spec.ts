import { expect, test, type Page } from "@playwright/test";
import { ALEX, CSRF, DANA, MORGAN, SAM, fields, open, openEditor, putDoc, readProcess, readSkill, readStandard, signIn } from "./helpers";

// The skill workbench on the editing screen: the skill as the server's generator would make it
// from what is on the screen now, the tips that would make it better (each going to its field),
// and its extra guidance. Nothing here is saved with the document; nothing is left changed.

const view = (page: Page) => page.getByRole("group", { name: "Show beside the fields" });
const skillText = (page: Page) => page.getByLabel(/as it would be made now$/);
/** A tip: the group by its sentence, the place by its name. */
const tip = (page: Page, sentence: RegExp, place: RegExp) => page.locator(".workbench-tips .tip-group", { hasText: sentence }).getByRole("button", { name: place });
const showAllTips = async (page: Page) => { const more = page.locator(".workbench-tips").getByRole("button", { name: /^Show all \d+ tips$/ }); if (await more.count()) await more.click(); };

test("the workbench of a pattern follows an edit, says it differs from the published skill, and saves nothing", async ({ page }) => {
  await signIn(page, ALEX);
  const before = await readSkill(page, "process-request-gcp-project");
  await openEditor(page, "process", "request-gcp-project");
  // what readers will see opens; the skill is the other view, with how many tips there are
  await expect(view(page).getByRole("button", { name: "What readers will see" })).toHaveAttribute("aria-pressed", "true");
  const skillButton = view(page).getByRole("button", { name: /^The skill · \d+ tips?$/ });
  await skillButton.click();
  await expect(page.getByRole("main", { name: "The skill" })).toBeVisible();
  // what a skill is, who gets it and that Publish hands it out
  await expect(page.locator(".workbench-lead")).toHaveText("A skill is a file engineers download from this pattern’s Skills tab, so that their AI coding assistant follows the pattern for them. Below is the skill as it would be made from what is on this screen now. Engineers get it when you publish.");
  await expect(page.locator(".workbench-state")).toHaveText("Same as the published skill.");
  await expect(skillText(page).locator(".md-h1")).toHaveText("Pattern: Request a GCP project");

  // an edit: the preview follows a moment later, made by the server, and differs now
  await fields(page).locator("[data-field=summary]").fill("Get a Google Cloud project for your team in a few days, with a budget and owners set.");
  await expect(skillText(page)).toContainText("Get a Google Cloud project for your team in a few days", { timeout: 10_000 });
  await expect(page.locator(".workbench-state")).toHaveText("Differs from the published skill: people get this once the changes are published.");
  // what changed, as the Publish dialog lists it
  await page.locator(".workbench-changes summary").click();
  await expect(page.locator(".workbench-changes li")).toHaveText([/^Summary changed/]);
  // Publish says that the skill is made again from what is published
  await page.locator(".edit-bar").getByRole("button", { name: "Publish…" }).click();
  await expect(page.getByRole("dialog", { name: /^Publish/ }).locator(".publish-skill")).toHaveText("Its skill is made again from this version. Engineers who saved it download it again to get the changes.");
  await page.getByRole("dialog", { name: /^Publish/ }).getByRole("button", { name: "Not yet" }).click();
  // Source: the whole file as it would be downloaded, front matter first
  await page.getByRole("group", { name: "Show the skill" }).getByRole("button", { name: "Source" }).click();
  await expect(skillText(page)).toContainText("---\nname: process-request-gcp-project\n");
  await page.getByRole("group", { name: "Show the skill" }).getByRole("button", { name: "Formatted" }).click();

  // nothing was stored: the published skill keeps its version and its text
  const after = await readSkill(page, "process-request-gcp-project");
  expect(after.skill.version).toBe(before.skill.version);
  expect(after.content).toBe(before.content);
  // the switch stays on the skill while editing
  await expect(view(page).getByRole("button", { name: /^The skill/ })).toHaveAttribute("aria-pressed", "true");
});

test("a tip goes to its field, the way the checker's list does, and is not a problem", async ({ page }) => {
  await signIn(page, ALEX);
  await openEditor(page, "process", "request-gcp-project");
  await view(page).getByRole("button", { name: /^The skill/ }).click();
  // the sentence once, the places it applies to as buttons
  await expect(page.locator(".workbench-tips .tip-group", { hasText: /^No result/ }).locator(".workbench-tip")).toHaveText([/^Step 6 /, /^Step 10 /]);
  await tip(page, /^No result/, /^Step 10 /).click();
  // the step is chosen and its result field, shown although empty, takes the keyboard
  await expect(fields(page).locator("input.step-title")).toHaveValue("Check you can open the project");
  await expect(fields(page).locator("[data-field=outcome]")).toBeFocused();
  // shown for a moment in a tone that is no problem and no warning, and with the focus ring after a click
  const field = fields(page).locator(".field", { has: page.locator("[data-field=outcome]") });
  await expect(field).toHaveClass(/\bvisited-field\b/);
  expect(await fields(page).locator("[data-field=outcome]").evaluate((e) => getComputedStyle(e).outlineStyle)).toBe("solid");
  await expect(fields(page).locator("[data-field=outcome]")).not.toHaveAttribute("aria-invalid", "true");
  await expect(fields(page).locator(".needs-fix")).toHaveCount(0);
  // writing it removes the tip
  await fields(page).locator("[data-field=outcome]").fill("You can open the project in the console");
  await expect(tip(page, /^No result/, /^Step 10 /)).toHaveCount(0);
});

test("a standard's workbench: the skill and the review agent, a tip in a folded group, extra guidance saved at once", async ({ page }) => {
  await signIn(page, DANA);
  await openEditor(page, "standard", "secure-logging");
  await view(page).getByRole("button", { name: /^The skill/ }).click();
  const picker = page.locator(".workbench .skill-picker");
  // the shared segmented control, as every "which of these" in the app, in one row with the rest
  await expect(picker).toHaveClass(/\bseg\b/);
  await expect(picker.getByRole("button")).toHaveText(["Skill", "Review agent"]);
  await picker.getByRole("button", { name: "Review agent" }).click();
  await expect(picker.getByRole("button", { name: "Review agent" })).toHaveAttribute("aria-pressed", "true");
  await expect(skillText(page)).toContainText("Not checked in this review");
  // the state line names the file shown
  await expect(page.locator(".workbench-state")).toHaveText("Same as the published review agent.");
  // the review agent's tips under their own heading, after the skill's; the rest behind "Show all"
  const tips = page.locator(".workbench-tips");
  await expect(tips.locator(".tip-group")).toHaveCount(3);
  await tips.getByRole("button", { name: "Show all 8 tips" }).click();
  await expect(tips.locator(".tip-group > p")).toHaveText([/^No reason why/, /^No good or bad example/, /^No signs of a violation/, /^If one of these is about some files only/]);
  await expect(tips.getByRole("heading", { name: "For the review agent" })).toBeVisible();
  // a tip about the files for the review opens "For reviewers" and goes to its field
  await tip(page, /^If one of these is about some files only/, /^SEC-LOG-01 /).click();
  await expect(fields(page).getByRole("button", { name: "For reviewers" })).toHaveAttribute("aria-expanded", "true");
  // the list was empty: a new empty row opens with the keyboard in it
  await expect(fields(page).getByRole("textbox", { name: "Files 1" })).toBeFocused();
  await expect(fields(page).getByRole("textbox", { name: "Files 1" })).toHaveValue("");
  // the guidance of each file, one under the other, each named after it, saved to it at once
  const extra = page.locator(".workbench-extra");
  await expect(extra).toContainText("It belongs to the published file, not to the standard, so it is added as soon as you save it, without Publish.");
  await expect(extra.getByRole("heading", { level: 3 })).toHaveText(["Extra guidance for the skill", "Extra guidance for the review agent"]);
  await extra.getByRole("button", { name: "Add guidance for the review agent" }).click();
  await expect(extra.getByRole("textbox", { name: "Extra guidance for the review agent" })).toHaveAttribute("placeholder", "e.g. Do not report files under gen/: they are generated.");
  // not the main button of the view: Publish is
  await expect(extra.getByRole("button", { name: "Save to the published review agent" })).not.toHaveClass(/\bprimary\b/);
  await extra.getByRole("button", { name: "Cancel" }).click();
  // the way to it from beside the tips
  await tips.getByRole("button", { name: "Add extra guidance" }).click();
  // the first file's box opens, as wide as the column, and comes into view with its buttons
  const box = extra.getByRole("textbox", { name: "Extra guidance for the skill" });
  await expect(box).toBeFocused();
  await expect(box).toBeInViewport();
  await expect(extra.getByRole("button", { name: "Save to the published skill" })).toBeInViewport();
  expect((await box.boundingBox())!.width).toBeGreaterThan((await extra.boundingBox())!.width - 40);
});

test("a member sees the workbench of what they may draft, writes no guidance; a reader gets no link to it", async ({ page }) => {
  await signIn(page, MORGAN);
  await open(page, "/p/request-gcp-project/skills");
  await page.getByRole("link", { name: "Improve this skill" }).click();
  // the editing screen opens on the workbench
  await expect(view(page).getByRole("button", { name: /^The skill/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".workbench-extra")).toContainText("Editors and the owners of its platform or practice write it.");
  await expect(page.locator(".workbench-extra").getByRole("button", { name: /guidance|Change/ })).toHaveCount(0);
  await signIn(page, SAM);
  await open(page, "/p/request-gcp-project/skills");
  await expect(page.getByRole("heading", { name: "Pattern: Request a GCP project", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Improve this skill" })).toHaveCount(0);
});

// ---------- round 1: every kind of tip lands the keyboard on its field

const STD = "wb-tips-standard", PAT = "wb-tips-pattern";

test.afterAll(async ({ request }) => {
  await request.post("/auth/dev/login", { data: { email: DANA }, headers: CSRF });
  await request.delete(`/api/standards/${STD}`, { headers: CSRF });
  await request.delete(`/api/processes/${PAT}`, { headers: CSRF });
});

test("every kind of tip of a standard goes to its field: the text box, or a new first row of an empty list", async ({ page }) => {
  await signIn(page, DANA);
  const src = (await readStandard(page, "secure-logging"))!;
  const doc = { ...src, id: STD, title: "Workbench tips standard", summary: "Logs kept safe.", scope: undefined, exceptionProcessId: undefined, resources: [],
    requirements: [
      { id: "WBT-01", title: "Bare rule", level: "must", statement: "Something must always be true here.", verification: { method: "review" } },
      { id: "WBT-02", title: "Seen in a change", level: "should", statement: "Something should be seen in a change.", rationale: "Because.", guidance: ["Do it."], examples: { good: ["x"] }, verification: { method: "review" }, review: { lookFor: ["a sign"] } },
    ] };
  const put = await putDoc(page, "standard", STD, doc);
  expect(put.ok(), await put.text()).toBeTruthy();
  await openEditor(page, "standard", STD);
  await view(page).getByRole("button", { name: /^The skill/ }).click();
  const tips = page.locator(".workbench-tips");
  await showAllTips(page);
  const landsOn: [RegExp, RegExp, () => import("@playwright/test").Locator][] = [
    [/^The summary is too short/, /^Summary$/, () => fields(page).locator("[data-field=summary]")],
    [/^No scope/, /^Scope$/, () => fields(page).locator(".field", { hasText: "Scope" }).locator("textarea").first()],
    [/^No reason why/, /^WBT-01 /, () => fields(page).locator(".field", { hasText: "Why" }).locator("textarea")],
    [/^No steps to comply/, /^WBT-01 /, () => fields(page).getByRole("textbox", { name: "Steps to comply 1" })],
    [/^No good or bad example/, /^WBT-01 /, () => fields(page).getByRole("textbox", { name: "Good examples 1" })],
    [/^No signs of a violation/, /^WBT-01 /, () => fields(page).getByRole("textbox", { name: "Signs of a violation in a pull request 1" })],
    [/^If one of these is about some files only/, /^WBT-02 /, () => fields(page).getByRole("textbox", { name: "Files 1" })],
  ];
  expect(await tips.locator(".workbench-tip").count()).toBe(landsOn.length);
  for (const [sentence, place, field] of landsOn) {
    await tip(page, sentence, place).click();
    await expect(field(), String(sentence)).toBeFocused();
  }
  // a tip is never marked as a problem, and the screen stays on the skill
  await expect(fields(page).locator(".needs-fix")).toHaveCount(0);
  // the empty rows the tips opened are not kept once left: nothing to fix, nothing changed
  await fields(page).locator("[data-field=statement]").focus();
  // (the last tip opened the first row of WBT-02's empty Files; its other lists have rows of their own)
  await expect(fields(page).getByRole("textbox", { name: "Files 1" })).toHaveCount(0);
  await expect(fields(page).getByRole("button", { name: "Add a file or folder" })).toBeVisible();
  await expect(view(page).getByRole("button", { name: /^The skill/ })).toHaveAttribute("aria-pressed", "true");
});

test("every kind of tip of a pattern goes to its field; a decision asks for nothing", async ({ page }) => {
  await signIn(page, DANA);
  const src = (await readProcess(page, "raise-servicenow-request"))!;
  const doc = { ...src, id: PAT, title: "Workbench tips pattern", summary: "Get one thing.", estimatedDuration: undefined,
    prerequisites: [{ title: "Approved cost centre" }],
    steps: [
      { id: "do-it", title: "Do the thing", actor: "me", type: "task", tool: "servicenow", next: [{ to: "works" }] },
      { id: "works", title: "Everything works?", actor: "me", type: "decision", next: [{ to: "do-it", label: "No" }, { to: "done", label: "Yes" }] },
      { id: "done", title: "Close it", actor: "me", type: "task", instructions: ["Close it."], outcome: "Closed", next: [] },
    ] };
  const put = await putDoc(page, "process", PAT, doc);
  expect(put.ok(), await put.text()).toBeTruthy();
  await openEditor(page, "process", PAT);
  await view(page).getByRole("button", { name: /^The skill/ }).click();
  const tips = page.locator(".workbench-tips");
  await showAllTips(page);
  const landsOn: [RegExp, RegExp, () => import("@playwright/test").Locator][] = [
    [/^The summary is too short/, /^Summary$/, () => fields(page).locator("[data-field=summary]")],
    [/^No typical lead time/, /^Typical lead time$/, () => fields(page).locator(".field", { hasText: "Typical lead time" }).locator("input")],
    [/^These prerequisites say nothing/, /^Prerequisite 1 /, () => fields(page).getByLabel("Pattern that provides prerequisite 1")],
    [/^No exact actions/, /^Step 1 /, () => fields(page).getByRole("textbox", { name: "Action 1" })],
    [/^Done in a tool/, /^Step 1 /, () => fields(page).getByRole("textbox", { name: "Link", exact: true })],
    [/^No result/, /^Step 1 /, () => fields(page).locator("[data-field=outcome]")],
  ];
  // the decision (step 2) has no tip
  await expect(tips.getByRole("button", { name: /^Step 2/ })).toHaveCount(0);
  expect(await tips.locator(".workbench-tip").count()).toBe(landsOn.length);
  for (const [sentence, place, field] of landsOn) {
    await tip(page, sentence, place).click();
    await expect(field(), String(sentence)).toBeFocused();
  }
  // a prerequisite gets a link on the screen; with one, its tip is gone
  await tip(page, /^These prerequisites/, /^Prerequisite 1/).click();
  await fields(page).getByLabel("Link for prerequisite 1").fill("https://finance.example.com/cost-centres");
  await expect(tips.getByRole("button", { name: /^Prerequisite 1/ })).toHaveCount(0);
});

test("the workbench stays open after Publish; on a phone the switch shows the view tapped and the fields say where they lead back to", async ({ page }) => {
  await signIn(page, DANA);
  await openEditor(page, "standard", STD);
  await view(page).getByRole("button", { name: /^The skill/ }).click();
  await fields(page).locator("[data-field=summary]").fill("A demo standard of the workbench, with a summary long enough to say when it applies.");
  await page.locator(".edit-bar").getByRole("button", { name: "Publish…" }).click();
  await page.getByRole("dialog", { name: /^Publish/ }).getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.locator(".edit-bar .eb-state")).toHaveAttribute("aria-label", /^Published\./);
  await expect(view(page).getByRole("button", { name: /^The skill/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".workbench-state")).toHaveText("Same as the published skill.", { timeout: 10_000 });

  await page.setViewportSize({ width: 390, height: 844 });
  await tip(page, /^No reason why/, /^WBT-01 /).click();
  await expect(fields(page).getByRole("button", { name: "Back to the skill" })).toBeVisible();
  // tapping the switch shows that view, over the fields
  await view(page).getByRole("button", { name: /^The skill/ }).click();
  await expect(page.locator(".workbench")).toBeInViewport();
  await view(page).getByRole("button", { name: "What readers will see" }).click();
  await expect(page.locator(".workbench")).toHaveCount(0);
});

test("a retired standard is told plainly that people have no skill from it", async ({ page }) => {
  await signIn(page, DANA);
  const doc = (await readStandard(page, STD))!;
  const put = await putDoc(page, "standard", STD, { ...doc, status: "deprecated" });
  expect(put.ok(), await put.text()).toBeTruthy();
  await openEditor(page, "standard", STD);
  await view(page).getByRole("button", { name: /^The skill/ }).click();
  await expect(page.locator(".workbench-state")).toHaveText("The standard is retired, so people have no skill from it. This is what it would say if the standard were brought back.");
  await expect(page.locator(".workbench-extra")).toContainText("The standard is retired: its extra guidance is kept and used again if it is brought back.");
});

test("the workbench's trouble is its own: a sentence that touches no work, and Try again", async ({ page }) => {
  await signIn(page, ALEX);
  let fail = true;
  await page.route("**/skill-preview", (route) => (fail ? route.fulfill({ status: 500, json: { error: "boom" } }) : route.continue()));
  await openEditor(page, "process", "request-gcp-project");
  await view(page).getByRole("button", { name: /^The skill/ }).click();
  await expect(page.locator(".workbench-problem")).toContainText("The skill could not be made just now. Your work on this screen is not affected.");
  fail = false;
  await page.locator(".workbench-problem").getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".workbench-state")).toHaveText("Same as the published skill.");
  await expect(page.locator(".workbench-problem")).toHaveCount(0);
});

test("while viewing as somebody else, Improve this skill stays where it is, unavailable", async ({ page }) => {
  await signIn(page, DANA);
  await open(page, "/admin/access");
  const res = await page.request.post("/api/admin/view-as", { data: { email: ALEX }, headers: CSRF });
  expect(res.ok()).toBeTruthy();
  await open(page, "/p/request-gcp-project/skills");
  await page.reload();
  const improve = page.getByRole("button", { name: "Improve this skill" });
  await expect(improve).toHaveAttribute("aria-disabled", "true");
  await expect(improve).toHaveAccessibleDescription(/viewing the portal as/i);
  await page.request.delete("/api/admin/view-as", { headers: CSRF });
});

test("at 1366 × 768 the skill starts on the first screen, also for the samples with the most tips", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page, DANA);
  for (const [kind, id] of [["process", "onboard-site-to-akamai"], ["standard", "code-review"], ["standard", "secure-logging"]] as const) {
    await openEditor(page, kind, id);
    await view(page).getByRole("button", { name: /^The skill/ }).click();
    await expect(skillText(page)).toBeVisible();
    const top = (await page.getByRole("heading", { name: "The skill", exact: true }).boundingBox())!;
    expect(top.y + top.height, `${id}: the heading of the skill is on the first screen`).toBeLessThanOrEqual(768);
  }
});

// On a phone, typing fast into a field reached from a tip kept every key: an effect that set state on
// every change (the save notice, the workbench's "Updating…") piled up React's updates (error 185)
// and dropped a key in about one run in six. Typed many times over, the whole text and no error.
test("on a phone every key typed into a field reached from a tip is kept, with no update loop", async ({ browser }) => {
  test.setTimeout(240_000);
  const text = "https://servicenow.example.com/change/apigee-proxy-release-with-a-really-long-path-name";
  for (let run = 0; run < 8; run++) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    await signIn(page, ALEX);
    await open(page, "/p/onboard-api-to-apigee/edit");
    await view(page).getByRole("button", { name: /^The skill/ }).click();
    await showAllTips(page);
    await tip(page, /^Done in a tool/, /^Step 9 /).tap();
    const field = fields(page).getByRole("textbox", { name: "Link", exact: true });
    await expect(field).toBeFocused();
    await page.keyboard.type(text);
    await expect(field).toHaveValue(text);
    expect(errors, `run ${run}`).toEqual([]);
    await ctx.close();
  }
});
