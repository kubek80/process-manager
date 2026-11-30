import { expect, test, type Page } from "@playwright/test";
import { ALEX, CSRF, openEditor, outline, readProcess, signIn } from "./helpers";

const ID = "editframe-demo";
test.beforeAll(async ({ request }) => {
  await request.post("/auth/dev/login", { data: { email: ALEX }, headers: CSRF });
  const src = (await readProcess(request, "request-gcp-project"))!;
  // a never-published copy with something to fix: the checker has an entry to go to
  const res = await request.put(`/api/processes/${ID}?base=0`, { data: { ...src, id: ID, title: "Editframe demo", status: "draft", summary: "Describe in one or two sentences what the reader gets at the end." }, headers: CSRF });
  expect(res.ok(), await res.text()).toBeTruthy();
});
test.afterAll(async ({ request }) => {
  await request.post("/auth/dev/login", { data: { email: ALEX }, headers: CSRF });
  await request.delete(`/api/processes/${ID}`, { headers: CSRF });
});

// The editing screen's frame never scrolls: whatever goes somewhere on it (a tip of the workbench,
// "To the skill", "and N more", an entry of the checker, the outline), only the column that holds
// the target moves; the editing bar stays at the top of the window.

async function still(page: Page, what: string) {
  await page.waitForTimeout(400);
  const at = await page.evaluate(() => ({ frame: document.querySelector(".edit-screen")!.scrollTop, bar: Math.round(document.querySelector(".edit-bar")!.getBoundingClientRect().top) }));
  expect(at, what).toEqual({ frame: 0, bar: 0 });
}

for (const size of [{ width: 1100, height: 800 }, { width: 1366, height: 900 }, { width: 1920, height: 1080 }]) {
  test(`at ${size.width} x ${size.height}, going somewhere on the editing screen never moves its frame or its bar`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(size);
    await signIn(page, ALEX);
    await openEditor(page, "process", ID);
    await page.getByRole("group", { name: "Show beside the fields" }).getByRole("button", { name: /^The skill/ }).click();
    await expect(page.getByRole("main", { name: "The skill" })).toBeVisible();
    const tips = page.locator(".workbench-tip");
    const n = Math.min(await tips.count(), 4);
    for (let i = 0; i < n; i++) {
      await page.locator(".workbench-tip").nth(i).click();
      await still(page, `tip ${i + 1}`);
    }
    await page.getByRole("button", { name: "To the skill" }).click();
    await still(page, "To the skill");
    const more = page.locator(".tip-more").first();
    if (await more.count()) { await more.click(); await still(page, "and N more"); }
    await outline(page, "About");
    await still(page, "the outline");
    // an entry of the checker
    await page.locator(".edit-bar .eb-status").click();
    await page.getByRole("dialog", { name: "What is to fix" }).getByRole("button").filter({ hasText: /summary/i }).first().click();
    await still(page, "an entry of the checker");
  });
}
