import { expect, test, type Page } from "@playwright/test";
import { ALEX, CSRF, DANA, MORGAN, SAM, fields, open, openEditor, putDoc, readProcess, readSkill, readStandard, signIn } from "./helpers";

// The skill workbench on the editing screen: the skill as the server's generator would make it
// from what is on the screen now, the tips that would make it better (each going to its field),
// and its extra guidance. Nothing here is saved with the document; nothing is left changed.

const view = (page: Page) => page.getByRole("group", { name: "Show beside the fields" });
const skillText = (page: Page) => page.getByLabel(/as it would be made now$/);

test("the workbench of a pattern follows an edit, says it differs from the published skill, and saves nothing", async ({ page }) => {
  await signIn(page, ALEX);
  const before = await readSkill(page, "process-request-gcp-project");
  await openEditor(page, "process", "request-gcp-project");
  // what readers will see opens; the skill is the other view, with how many tips there are
  await expect(view(page).getByRole("button", { name: "What readers will see" })).toHaveAttribute("aria-pressed", "true");
  const skillButton = view(page).getByRole("button", { name: /^The skill · \d+ tips?$/ });
  await skillButton.click();
  await expect(page.getByRole("main", { name: "The skill" })).toBeVisible();
  await expect(page.locator(".workbench-state")).toHaveText("Same as the published skill.");
  await expect(skillText(page).locator("h4")).toHaveText("Pattern: Request a GCP project");

  // an edit: the preview follows a moment later, made by the server, and differs now
  await fields(page).locator("[data-field=summary]").fill("Get a Google Cloud project for your team in a few days, with a budget and owners set.");
  await expect(skillText(page)).toContainText("Get a Google Cloud project for your team in a few days", { timeout: 10_000 });
  await expect(page.locator(".workbench-state")).toHaveText("Differs from the published skill: people get this once the changes are published.");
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
  const tips = page.getByRole("region", { name: "To make the skill better" }).or(page.locator(".workbench-tips"));
  const tip = tips.getByRole("button", { name: /^Step 10 .*No result/ });
  await tip.click();
  // the step is chosen and its result field, shown although empty, takes the keyboard
  await expect(fields(page).locator("input.step-title")).toHaveValue("Check you can open the project");
  await expect(fields(page).locator("[data-field=outcome]")).toBeFocused();
  await expect(fields(page).locator("[data-field=outcome]")).not.toHaveAttribute("aria-invalid", "true");
  await expect(fields(page).locator(".needs-fix")).toHaveCount(0);
  // writing it removes the tip
  await fields(page).locator("[data-field=outcome]").fill("You can open the project in the console");
  await expect(tips.getByRole("button", { name: /^Step 10 .*No result/ })).toHaveCount(0);
});

test("a standard's workbench: the skill and the review agent, a tip in a folded group, extra guidance saved at once", async ({ page }) => {
  await signIn(page, DANA);
  await openEditor(page, "standard", "secure-logging");
  await view(page).getByRole("button", { name: /^The skill/ }).click();
  const picker = page.locator(".workbench .skill-picker");
  await expect(picker.getByRole("tab")).toHaveText(["Skill", "Review agent"]);
  await picker.getByRole("tab", { name: "Review agent" }).click();
  await expect(skillText(page)).toContainText("Not checked in this review");
  // a tip about the files for the review opens "For reviewers" and goes to its field
  await page.locator(".workbench-tips").getByRole("button", { name: /^SEC-LOG-01 .*No files named/ }).click();
  await expect(fields(page).getByRole("button", { name: "For reviewers" })).toHaveAttribute("aria-expanded", "true");
  await expect(fields(page).getByRole("button", { name: "Add a file or folder" })).toBeFocused();
  // extra guidance is said to go to the published skill at once
  await expect(page.locator(".workbench-extra")).toContainText("Unlike the rest of this screen, extra guidance does not wait for Publish");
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
  await expect(page.getByRole("heading", { name: "Pattern: Request a GCP project" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Improve this skill" })).toHaveCount(0);
});

// ---------- round 1: every kind of tip lands the keyboard on its field

const STD = "wb-tips-standard", PAT = "wb-tips-pattern";

test.afterAll(async ({ request }) => {
  await request.post("/auth/dev/login", { data: { email: DANA }, headers: CSRF });
  await request.delete(`/api/standards/${STD}`, { headers: CSRF });
  await request.delete(`/api/processes/${PAT}`, { headers: CSRF });
});

test("every kind of tip of a standard goes to its field: the text box, or the button that adds the first row", async ({ page }) => {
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
  const landsOn: [RegExp, () => import("@playwright/test").Locator][] = [
    [/^About.*summary is too short/, () => fields(page).locator("[data-field=summary]")],
    [/^Scope and exceptions.*No scope/, () => fields(page).locator(".field", { hasText: "Scope" }).locator("textarea").first()],
    [/^WBT-01 .*No reason why/, () => fields(page).locator(".field", { hasText: "Why" }).locator("textarea")],
    [/^WBT-01 .*No steps to comply/, () => fields(page).getByRole("button", { name: "Add a step to comply" })],
    [/^WBT-01 .*No good or bad example/, () => fields(page).getByRole("button", { name: "Add a good example" })],
    [/^WBT-01 .*No signs of a violation/, () => fields(page).getByRole("button", { name: "Add a sign of a violation" })],
    [/^WBT-02 .*No files named/, () => fields(page).getByRole("button", { name: "Add a file or folder" })],
  ];
  expect(await tips.locator(".workbench-tip").count()).toBe(landsOn.length);
  for (const [tip, field] of landsOn) {
    await tips.getByRole("button", { name: tip }).click();
    await expect(field(), String(tip)).toBeFocused();
  }
  // a tip is never marked as a problem, and the screen stays on the skill
  await expect(fields(page).locator(".needs-fix")).toHaveCount(0);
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
  const landsOn: [RegExp, () => import("@playwright/test").Locator][] = [
    [/^About.*summary is too short/, () => fields(page).locator("[data-field=summary]")],
    [/^About.*No typical lead time/, () => fields(page).locator(".field", { hasText: "Typical lead time" }).locator("input")],
    [/^Prerequisite 1 .*what to do when it is missing/, () => fields(page).getByLabel("Pattern that provides prerequisite 1")],
    [/^Step 1 .*no exact actions/, () => fields(page).getByRole("button", { name: "Add action" })],
    [/^Step 1 .*no link to the place/, () => fields(page).getByRole("textbox", { name: "Link", exact: true })],
    [/^Step 1 .*No result/, () => fields(page).locator("[data-field=outcome]")],
  ];
  // the decision (step 2) has no tip
  await expect(tips.getByRole("button", { name: /^Step 2/ })).toHaveCount(0);
  expect(await tips.locator(".workbench-tip").count()).toBe(landsOn.length);
  for (const [tip, field] of landsOn) {
    await tips.getByRole("button", { name: tip }).click();
    await expect(field(), String(tip)).toBeFocused();
  }
  // a prerequisite gets a link on the screen; with one, its tip is gone
  await tips.getByRole("button", { name: /^Prerequisite 1/ }).click();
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
  await page.locator(".workbench-tips").getByRole("button", { name: /^WBT-01 .*No reason why/ }).click();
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
  await expect(improve).toBeDisabled();
  await expect(improve).toHaveAttribute("title", /viewing the portal as/i);
  await page.request.delete("/api/admin/view-as", { headers: CSRF });
});
