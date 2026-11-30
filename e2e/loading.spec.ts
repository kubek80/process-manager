import { expect, test, type Page } from "@playwright/test";
import { ALEX, DANA, open, openEditor, signIn } from "./helpers";

// Rule 3: a part fetched on demand that cannot be fetched fails alone, in the box that needed it,
// and Try again fetches it afresh. Around it nothing is lost: Admin's one draft of the lists, the
// skill as text, the editing screen's fields. After a second failure the box says that reloading
// will help, and what to do first. Never "Undoing the last change usually brings the screen back".

const fail = (page: Page, part: RegExp) => page.route(part, (route) => route.abort("internetdisconnected"));
const heard = (page: Page) => page.locator("#announce-assertive");

test("the description's editor that cannot be fetched: only its box says so, the lists' draft stays, Try again fetches it", async ({ page }) => {
  await signIn(page, ALEX);
  await open(page, "/admin/teams/teams/dns-team");
  // an unsaved change in Teams, then Services while the editor cannot be fetched
  await page.getByRole("textbox", { name: "What they do" }).fill("Changed, not saved yet.");
  await expect(page.locator(".cat-save-text")).toHaveText("Unsaved changes to the lists");
  await fail(page, /RichEditor-[^/]*\.js/);
  await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: /^Services/ }).click();
  await expect(page).toHaveURL(/#\/admin\/services/);
  const box = page.locator(".cat-detail .part-failed");
  await expect(box.locator(".alert-title")).toHaveText("The editor of the description could not be loaded.");
  await expect(heard(page)).toContainText("The editor of the description could not be loaded.");
  // the rest of the page and the one draft are there; the description shows as it is stored
  await expect(page.getByRole("textbox", { name: /^Summary/ })).toBeVisible();
  await expect(box.locator(".rich-as-stored")).toContainText("What you get");
  await expect(page.locator(".cat-save-text")).toHaveText("Unsaved changes to the lists");
  await expect(page.getByText("This page could not be loaded")).toHaveCount(0);
  // a second failure: reloading will help, after saving
  await box.getByRole("button", { name: "Try again" }).click();
  await expect(box).toContainText("It still could not be loaded. Reloading the page will help. Save the lists first");
  // the connection is back: Try again fetches it afresh
  await page.unroute(/RichEditor-[^/]*\.js/);
  await box.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".cat-detail .rich-edit-area")).toBeVisible();
  await expect(page.locator(".cat-save-text")).toHaveText("Unsaved changes to the lists");
  // the change made in Teams is still in the draft
  await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: /^Teams/ }).click();
  await expect(page.getByRole("textbox", { name: "What they do" })).toHaveValue("Changed, not saved yet.");
});

test("the formatted skill that cannot be fetched: the page stays, the skill shows as text, Try again formats it", async ({ page }) => {
  await signIn(page, DANA);
  await fail(page, /\/Markdown-[^/]*\.js/);
  await open(page, "/s/secure-logging/skills");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Secure logging");
  const box = page.locator(".skill-formatted .part-failed");
  await expect(box.locator(".alert-title")).toHaveText("The formatted text could not be loaded.");
  await expect(box.locator("pre.skill-as-text")).toContainText("# Standard: Secure logging");
  await page.unroute(/\/Markdown-[^/]*\.js/);
  await box.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".skill-formatted .markdown h3, .skill-formatted .markdown .md-h1").first()).toBeVisible();
});

test("on the editing screen a part that cannot be fetched leaves the fields and never advises to undo", async ({ page }) => {
  await signIn(page, ALEX);
  await fail(page, /\/Markdown-[^/]*\.js/);
  await openEditor(page, "process", "request-gcp-project");
  await page.locator(".edit-middle").getByRole("button", { name: /^The skill/ }).click();
  await expect(page.locator(".workbench .part-failed .alert-title").first()).toHaveText("The formatted text could not be loaded.");
  await expect(page.locator(".edit-fields")).toBeVisible();
  await expect(page.getByText("Undoing the last change usually brings the screen back")).toHaveCount(0);
  await expect(page.getByText("The editing screen could not show this")).toHaveCount(0);
});
