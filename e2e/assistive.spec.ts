import { expect, test, type Page } from "@playwright/test";
import { ALEX, CSRF, DANA, RILEY, SAM, open, readProcess, signIn } from "./helpers";

// The rules of the keyboard and of assistive technology, each with one mechanism in the app:
// focus is never lost (src/lib/focus.ts and the actions that hand it on), one announcer
// (src/lib/announce.ts), one tabs behaviour (Tabs.tsx), names and descriptions (Field,
// src/lib/fieldNames.ts, `unavailable`), and a heading outline without skipped levels.

/** What has the keyboard: never the page itself. */
async function active(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return { body: !el || el === document.body, tag: el?.tagName.toLowerCase() ?? "", name: (el?.getAttribute("aria-label") || el?.textContent || "").replace(/\s+/g, " ").trim(),
      cls: String(el?.className ?? ""), pressed: el?.getAttribute("aria-pressed") ?? null, current: el?.getAttribute("aria-current") ?? null, field: el?.getAttribute("data-field") ?? null };
  });
}
const heard = (page: Page) => page.locator("#announce-polite");

test("a switch keeps the keyboard on itself: the workbench's view, a skill's file, Formatted | Source", async ({ page }) => {
  await signIn(page, RILEY);
  await open(page, "/s/secure-logging/edit");
  const skill = page.getByRole("button", { name: /^The skill/ }).first();
  await skill.focus();
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await active(page)).name).toMatch(/^The skill/);
  expect((await active(page)).pressed).toBe("true");
  await page.getByRole("button", { name: "What readers will see" }).first().focus();
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await active(page)).name).toBe("What readers will see");

  await open(page, "/s/secure-logging/skills");
  await page.getByRole("button", { name: /^Review agent/ }).focus();
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await active(page)).name).toMatch(/^Review agent/);
  expect((await active(page)).pressed).toBe("true");
  await page.getByRole("button", { name: "Source", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await active(page)).name).toBe("Source");
});

test("tabs are tabs: one Tab stop, the arrows choose, a panel named by its tab", async ({ page }) => {
  await signIn(page, SAM);
  await open(page, "/p/onboard-api-to-apigee/flow");
  const list = page.getByRole("tablist", { name: /Onboard an API to Apigee: views/ });
  await expect(list.getByRole("tab")).toHaveCount(4);
  const map = list.getByRole("tab", { name: "Map" });
  await expect(map).toHaveAttribute("tabindex", "0");
  await expect(list.getByRole("tab", { name: "Checklist" })).toHaveAttribute("tabindex", "-1");
  await map.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/\/p\/onboard-api-to-apigee\/list/);
  await expect(list.getByRole("tab", { name: "Checklist" })).toBeFocused();
  await expect(page.getByRole("tabpanel", { name: "Checklist" })).toBeVisible();
  await page.keyboard.press("End");
  await expect(list.getByRole("tab", { name: "Skills" })).toBeFocused();
  await expect(list.getByRole("tab", { name: "Skills" })).toHaveAttribute("aria-controls", "process-views-panel");
  // a standard's tabs the same way
  await open(page, "/s/secure-logging/doc");
  await page.getByRole("tab", { name: "Requirements" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "Skills" })).toBeFocused();
  await expect(page.getByRole("tabpanel", { name: "Skills" })).toBeVisible();
});

test("a new page puts the keyboard on its heading; Back puts it where it was", async ({ page }) => {
  await signIn(page, SAM);
  await open(page, "/standards");
  const link = page.locator(".card-link", { hasText: "Secure logging" }).first();
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Secure logging");
  await expect.poll(async () => (await active(page)).tag).toBe("h1");
  await page.goBack();
  await expect.poll(async () => (await active(page)).name).toContain("Secure logging");
  // a filter changes the address in place: the keyboard stays
  await open(page, "/patterns?architecture=api-first");
  const chip = page.locator(".filter-chosen .filter-chip").first();
  await chip.focus();
  await page.keyboard.press("Enter");
  // the chip is gone: the keyboard on the list's count
  await expect.poll(async () => (await active(page)).cls).toContain("list-count");
});

test("Admin: a new entry's Name, the usual headings, Remove named by what it removes, Save keeps the keyboard", async ({ page, request }) => {
  await signIn(page, ALEX);
  await open(page, "/admin/services/dns-record-change");
  await page.getByRole("button", { name: "New service" }).click();
  await page.locator(".cat-new").getByLabel("Name").fill("Badge request");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await active(page)).field).toBe("name");
  await page.getByRole("button", { name: "Start with the usual headings" }).focus();
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await active(page)).cls).toContain("rich-edit-area");
  // the editor's prompts are no text of the description: three empty paragraphs
  expect(await page.locator(".rich-edit-area p").evaluateAll((ps) => ps.map((p) => p.textContent))).toEqual(["", "", ""]);
  // Remove says what it removes; afterwards the keyboard is on the entry shown, never on another Remove
  const remove = page.getByRole("button", { name: "Remove this service: Badge request" });
  await remove.focus();
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await active(page)).current).toBe("true");
  expect((await active(page)).name).not.toMatch(/^Remove/);
  await expect(heard(page)).toHaveText(/Badge request removed/);
  // Save changes keeps the keyboard (it says Saved); the change is made to the DNS record change
  await page.locator(".cat-item", { hasText: "DNS record change" }).click();
  await expect(page.locator(".cat-item[aria-current=true]")).toContainText("DNS record change");
  const save = page.locator(".cat-save").getByRole("button", { name: "Save changes" });
  await page.getByRole("textbox", { name: "Summary" }).fill("A changed summary of the DNS record change.");
  await save.focus();
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await active(page)).name).toBe("Saved");
  await expect(heard(page)).toHaveText(/^Saved/);
  // put it back
  await page.getByRole("textbox", { name: "Summary" }).fill("A new, changed or removed record in the company's DNS zones, such as a CNAME for a site or a TXT record for a check.");
  await save.click();
  void request; void CSRF;
});

test("a dialog opened from More gives the keyboard back to More", async ({ page }) => {
  await signIn(page, RILEY);
  await open(page, "/s/secure-logging/edit");
  const more = page.locator(".edit-bar").getByRole("button", { name: "More" });
  await more.focus();
  await page.keyboard.press("Enter");
  const item = page.getByRole("menuitem", { name: /Versions/ });
  await expect(item).toBeFocused();
  // a focused menu item has a ring
  expect(await item.evaluate((e) => getComputedStyle(e).outlineStyle)).toBe("solid");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
});

test("one announcer: Copy, Alt + Page Down and the counts of a search are heard in the lasting region", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page, RILEY);
  await open(page, "/s/secure-logging/skills");
  await expect(page.locator("#announce-polite")).toHaveAttribute("aria-live", "polite");
  await page.getByRole("button", { name: /^Copy the skill/ }).click();
  await expect(heard(page)).toHaveText("The skill is copied.");
  // the messages bottom right are no status born with their words: the lasting region says them
  await expect(page.locator(".toasts [role=status]")).toHaveCount(0);
  await open(page, "/s/secure-logging/edit/SEC-LOG-01");
  await page.getByRole("textbox", { name: "Short name" }).focus();
  await page.keyboard.press("Alt+PageDown");
  await expect(heard(page)).toHaveText(/^Requirement: SEC-LOG-02/);
  await signIn(page, DANA);
  await open(page, "/admin/skills");
  await page.getByRole("textbox", { name: "Search skills" }).fill("logging");
  await expect(heard(page)).toHaveText(/^\d+ skills? shown\./);
});

test("a field's name is its label; its hint and its problem are its description; every field of a requirement is marked and reached", async ({ page }) => {
  await signIn(page, RILEY);
  await open(page, "/s/secure-logging/edit/SEC-LOG-01");
  const rule = page.getByRole("textbox", { name: "The rule", exact: true });
  await expect(rule).toHaveAccessibleDescription("One or two sentences that can be checked");
  for (const [name, field] of [["Short name", "title"], ["The rule", "statement"]] as const) {
    const box = page.getByRole("textbox", { name, exact: true });
    const before = await box.inputValue();
    await box.fill("");
    await expect(box).toHaveAttribute("aria-invalid", "true");
    await expect(box).toHaveAccessibleDescription(/\S.*\S.*\S/);
    // the checker's item puts the keyboard in it
    await page.locator(".edit-bar .eb-status").click();
    await page.locator("#edit-checker").getByRole("button").filter({ hasText: /SEC-LOG-01/ }).first().click();
    await expect.poll(async () => (await active(page)).field).toBe(field);
    await box.fill(before);
    await expect(box).not.toHaveAttribute("aria-invalid", "true");
  }
  // a step's name, a standard's name and a service's name the same way
  await open(page, "/s/secure-logging/edit");
  const name = page.getByRole("textbox", { name: "Name", exact: true });
  const was = await name.inputValue();
  await name.fill("");
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await name.fill(was);
  // a field built with a hint of its own: label, then a space, then the hint
  await signIn(page, ALEX);
  await open(page, "/admin/services/dns-record-change");
  const also = page.getByRole("textbox", { name: "Also called", exact: true });
  await expect(also).toHaveAccessibleDescription(/^Other names people use for it/);
  await expect(page.locator(".field-label", { hasText: "Also called" })).toHaveText(/^Also called Other names/);
});

test("the heading outline of the main screens skips no level and has one h1", async ({ page }) => {
  const screens: [string, string][] = [
    [SAM, "/s/secure-logging/doc"], [SAM, "/s/secure-logging/skills"], [SAM, "/p/onboard-api-to-apigee/skills"], [SAM, "/services"], [SAM, "/team/dns-team"],
    [DANA, "/admin/skills"], [DANA, "/admin/theming"], [RILEY, "/s/secure-logging/edit"],
  ];
  const wrong: string[] = [];
  for (const [who, hash] of screens) {
    await signIn(page, who);
    await open(page, hash);
    await page.waitForLoadState("networkidle");
    if (hash.endsWith("/edit")) { await page.getByRole("button", { name: /^The skill/ }).first().click(); await page.waitForTimeout(800); }
    const levels = await page.evaluate(() => [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")]
      .filter((h) => !h.closest("[aria-hidden=true], [inert], .theme-preview, .preview-pane"))
      .map((h) => ({ l: Number(h.tagName[1]), t: (h.textContent ?? "").trim().slice(0, 40) })));
    if (levels.filter((h) => h.l === 1).length !== 1) wrong.push(`${hash}: ${levels.filter((h) => h.l === 1).length} h1`);
    for (let i = 1; i < levels.length; i++) if (levels[i].l > levels[i - 1].l + 1) wrong.push(`${hash}: “${levels[i - 1].t}” h${levels[i - 1].l} then “${levels[i].t}” h${levels[i].l}`);
  }
  expect(wrong).toEqual([]);
});

test("a control that cannot be used stays reachable, with its reason as its description", async ({ page }) => {
  await signIn(page, RILEY);
  await open(page, "/s/secure-logging/edit");
  for (const name of [/^Save draft/, /^Publish/]) {
    const b = page.locator(".edit-bar").getByRole("button", { name }).first();
    await expect(b).toHaveAttribute("aria-disabled", "true");
    await expect(b).not.toHaveAttribute("disabled");
    await expect(b).toHaveAccessibleDescription(/\S/);
  }
  await signIn(page, ALEX);
  await open(page, "/admin/services/dns-record-change");
  const remove = page.getByRole("button", { name: "Remove this service: DNS record change" });
  await expect(remove).toHaveAttribute("aria-disabled", "true");
  await expect(remove).toHaveAccessibleDescription(/used by|Still/i);
  // the chosen entry of the list is the current one; its name is its name, the number in words
  const chosen = page.locator(".cat-item[aria-current=true]");
  await expect(chosen).toHaveAccessibleName("DNS record change");
  await expect(chosen).toHaveAccessibleDescription(/Requested by 1 pattern/);
  await expect(page.getByRole("navigation", { name: "Admin" })).toBeVisible();
});

test("Publish is announced as what it settled on, never the bar's passing state", async ({ page, request }) => {
  test.setTimeout(90_000);
  await request.post("/auth/dev/login", { data: { email: ALEX }, headers: CSRF });
  const src = (await readProcess(request, "request-github-repository"))!;
  const ids = ["assistive-publish-a", "assistive-publish-b"];
  for (const [i, id] of ids.entries()) {
    const res = await request.put(`/api/processes/${id}?base=0`, { data: { ...src, id, title: `Assistive publish ${i}`, status: i === 0 ? "active" : "draft" }, headers: CSRF });
    expect(res.ok(), await res.text()).toBeTruthy();
  }
  try {
    await signIn(page, ALEX);
    const record = () => page.evaluate(() => {
      const w = window as unknown as { said: string[] };
      w.said = [];
      for (const id of ["announce-polite", "announce-assertive"]) {
        const el = document.getElementById(id)!;
        new MutationObserver(() => { if (el.textContent?.trim()) w.said.push(el.textContent.trim()); }).observe(el, { childList: true, characterData: true, subtree: true });
      }
    });
    const said = () => page.evaluate(() => (window as unknown as { said: string[] }).said);
    const publishNow = async () => {
      await page.locator(".edit-bar").getByRole("button", { name: "Publish…" }).click();
      await page.getByRole("dialog", { name: /^Publish/ }).getByRole("button", { name: "Publish", exact: true }).click();
      await expect(page.locator(".edit-bar .eb-state")).toHaveAttribute("aria-label", /^Published\./);
      await page.waitForTimeout(2500);
    };
    // a working draft of a published pattern
    await page.goto(`/#/p/${ids[0]}/edit`);
    await page.locator(".edit-preview .block").first().click();
    await page.locator(".edit-fields").getByLabel(/^What happens/).fill("Choose a name and a template, carefully");
    await page.locator(".edit-bar").getByRole("button", { name: "Save draft" }).click();
    await expect(page.locator(".edit-bar .eb-saved")).toHaveText(/^Draft saved/);
    await page.waitForTimeout(1500);
    await record();
    await publishNow();
    let words = await said();
    expect(words.join(" | ")).not.toMatch(/Unpublished changes|Readers still see/);
    expect(words).toContain("Published. Readers now see version 2.");
    // a first publication
    await page.goto(`/#/p/${ids[1]}/edit`);
    await expect(page.locator(".edit-bar")).toBeVisible();
    await page.waitForTimeout(1500);
    await record();
    await publishNow();
    words = await said();
    expect(words.join(" | ")).not.toMatch(/Unpublished changes|Readers still see|Draft\./);
    expect(words.some((w) => /^Published\. Everybody can now find this pattern\./.test(w))).toBe(true);
  } finally {
    for (const id of ids) await request.delete(`/api/processes/${id}`, { headers: CSRF });
  }
});
