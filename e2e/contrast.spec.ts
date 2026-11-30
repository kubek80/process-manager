import { expect, test, type Locator, type Page } from "@playwright/test";
import { ALEX, DANA, RILEY, SAM, clearFeedback, open, report, signIn } from "./helpers";

// The fifth round's rules for every look, both themes: a faded edge never hides a focus ring (no
// mask on a focusable element or anything around it up to its scroller); a link inside running text
// is underlined; a disabled button keeps its words legible; open feedback is the warning family
// everywhere; a chosen filter's chip is outlined in the controls' line; the current place in the
// bar has a mark of its own.

/** Every element from `el` up to the page, with a mask that would cut its outline. */
const masked = (el: Locator) => el.evaluate((e) => {
  const out: string[] = [];
  for (let n: Element | null = e; n; n = n.parentElement) {
    const s = getComputedStyle(n);
    const m = s.maskImage || s.getPropertyValue("-webkit-mask-image");
    if (m && m !== "none") out.push(`${n.tagName.toLowerCase()}.${n.className}`);
  }
  return out;
});
/** The contrast of an element's text against its own background, as computed. */
const ownContrast = (el: Locator) => el.evaluate((e) => {
  const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
  const lum = ([r, g, b]: number[]) => [r, g, b].map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const s = getComputedStyle(e);
  const a = lum(rgb(s.color)), b = lum(rgb(s.backgroundColor));
  return { ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), opacity: Number(s.opacity) };
});
const token = (page: Page, name: string) => page.evaluate((n) => { const d = document.createElement("div"); d.style.color = `var(${n})`; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; }, name);

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: a faded edge never hides the focus ring: no mask on what has the keyboard, nor around it`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await signIn(page, DANA);
    await page.addInitScript((t) => { try { localStorage.setItem("pm:theme", t); } catch { /* ignore */ } }, theme);
    // the Admin strip on a phone, which scrolls sideways with a faded edge
    await page.setViewportSize({ width: 390, height: 800 });
    await open(page, "/admin/access");
    const link = page.locator(".admin-nav a").nth(3);
    await link.focus();
    await expect(page.locator(".admin-nav-frame")).toHaveAttribute("data-fade", /end|start/);
    expect(await masked(link)).toEqual([]);
    // a formatted skill whose code block is wider than its box takes the keyboard to scroll it
    await page.setViewportSize({ width: 800, height: 900 });
    await open(page, "/s/infrastructure-as-code/skills");
    const block = page.locator(".markdown pre.md-code[tabindex='0']").first();
    await expect(block).toBeVisible();
    await block.focus();
    await expect(block.locator("xpath=..")).toHaveAttribute("data-fade", /end/);
    expect(await masked(block)).toEqual([]);
    expect(await block.evaluate((e) => getComputedStyle(e).outlineStyle)).not.toBe("none");
    // no box around each line of a code block
    expect(await block.locator("code").evaluate((e) => getComputedStyle(e).borderTopWidth)).toBe("0px");
    // the lists' tabs where they scroll sideways (Admin › Tools at a tablet width)
    await page.setViewportSize({ width: 800, height: 900 });
    await open(page, "/admin/tools/tools");
    const tab = page.locator(".tabs.cat-kinds [role='tab']").last();
    await tab.focus();
    expect(await masked(tab)).toEqual([]);
  });
}

test("a link inside running text is underlined in every look; one that stands alone is not", async ({ page }) => {
  await signIn(page, RILEY);
  await open(page, "/s/secure-logging/skills");
  const improve = page.locator(".skill-purpose a.improve-skill");
  await expect(improve).toBeVisible();
  expect(await improve.evaluate((e) => getComputedStyle(e).textDecorationLine)).toBe("underline");
  // a sentence on Home that holds a link
  await open(page, "/");
  const prose = page.locator("p.ask-for-it a").first();
  expect(await prose.evaluate((e) => getComputedStyle(e).textDecorationLine)).toBe("underline");
  // a card's title and the bar's places stand alone
  await open(page, "/standards");
  expect(await page.locator(".card-link").first().evaluate((e) => getComputedStyle(e).textDecorationLine)).toBe("none");
  expect(await page.locator("nav.nav a").first().evaluate((e) => getComputedStyle(e).textDecorationLine)).toBe("none");
});

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: a disabled button keeps its words legible, on the editing bar and in Admin`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.addInitScript((t) => { try { localStorage.setItem("pm:theme", t); } catch { /* ignore */ } }, theme);
    await signIn(page, RILEY);
    await open(page, "/s/secure-logging/edit");
    for (const name of [/^Save draft/, /^Publish/]) {
      const b = page.locator(".edit-bar").getByRole("button", { name }).first();
      await expect(b).toBeDisabled();
      const c = await ownContrast(b);
      expect(c.opacity, `${name}`).toBe(1);
      expect(c.ratio, `${name}`).toBeGreaterThanOrEqual(3);
    }
    await signIn(page, ALEX);
    await open(page, "/admin/services/dns-record-change");
    await page.getByRole("textbox", { name: /^Name/ }).fill("");
    const save = page.locator(".cat-save").getByRole("button", { name: "Save changes" });
    await expect(save).toHaveAttribute("aria-disabled", "true");
    const c = await ownContrast(save);
    expect(c.opacity).toBe(1);
    expect(c.ratio).toBeGreaterThanOrEqual(3);
  });
}

test("open feedback is the warning family everywhere: the requirement's flag, the outline's flag", async ({ page, request }) => {
  await report(request, SAM, { targetKind: "standard", targetId: "secure-logging", itemId: "SEC-LOG-01", kind: "unclear", text: "Contrast demo: does this cover traces?" });
  try {
    await signIn(page, RILEY);
    await open(page, "/s/secure-logging/doc");
    const flag = page.locator(".req .report.has").first();
    await expect(flag).toBeVisible();
    expect(await flag.evaluate((e) => getComputedStyle(e).color)).toBe(await token(page, "--warn"));
    await open(page, "/s/secure-logging/edit");
    const outline = page.locator(".outline-flag").first();
    await expect(outline).toBeVisible();
    expect(await outline.evaluate((e) => getComputedStyle(e).color)).toBe(await token(page, "--warn"));
  } finally {
    await clearFeedback(request, "standard", "secure-logging");
  }
});

test("a chosen filter's chip is outlined in the controls' line; the current place in the bar has a 2 px mark in the brand", async ({ page }) => {
  await signIn(page, SAM);
  await open(page, "/patterns?architecture=api-first");
  const chip = page.locator(".filter-chosen .filter-chip").first();
  await expect(chip).toBeVisible();
  expect(await chip.evaluate((e) => getComputedStyle(e).borderTopColor)).toBe(await token(page, "--control-line"));
  await open(page, "/services?team=dns-team");
  expect(await page.locator(".filter-chosen .filter-chip").first().evaluate((e) => getComputedStyle(e).borderTopColor)).toBe(await token(page, "--control-line"));
  // the current place: the line under it, without changing the widths the bar measures
  const on = page.locator("nav.nav a.nav-link.on");
  const after = await on.evaluate((e) => { const s = getComputedStyle(e, "::after"); return { h: s.height, bg: s.backgroundColor, pos: s.position }; });
  expect(after).toEqual({ h: "2px", bg: await token(page, "--accent"), pos: "absolute" });
});
