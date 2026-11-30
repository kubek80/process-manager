import { expect, test, type Page } from "@playwright/test";
import { ALEX, DANA, MORGAN, SAM, fields, open, openEditor, readSkill, signIn } from "./helpers";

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
  await expect(fields(page).locator(".field", { hasText: "Files" }).getByRole("button", { name: "Add" })).toBeFocused();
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
