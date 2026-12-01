import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { CSRF, DANA, open, signIn } from "./helpers";

// Rule 4: long words never widen a page or leave their box. A pattern, a standard, a service, an
// architecture and a team are stored with a 120-character word and the longest allowed values in
// every field people type; their pages, the lists, the cards, a step's panel, the checklist, the
// editing screen and the Skills tab are gone through at 390 and 1366 pixels, and the page fails
// when it scrolls sideways or a named element leaves the box that holds it. Removed afterwards:
// other tests count what there is.

const W = (n: number, from = "Superlongunbrokenword") => (from + "x".repeat(200)).slice(0, n);
const URL120 = ("https://wiki.example.com/" + "a-very-long-address-without-any-space-".repeat(4)).slice(0, 120);
const P = "longword-pattern", S = "longword-standard", SV = "longword-service", T = "longword-team", A = "longword-arch";
const SV_PROCESS = "1.0", SV_STANDARD = "1.0";
const ARCHES = Array.from({ length: 20 }, (_, i) => ({ id: `longword-arch-${i + 1}`, name: `${W(30, `Archtag${i + 1}`)}` }));

async function as(request: APIRequestContext, email: string) {
  await request.post("/auth/dev/login", { data: { email }, headers: CSRF });
}
async function lists(request: APIRequestContext) {
  const got = await request.get("/api/catalog");
  return { lists: await got.json(), base: got.headers()["x-document-version"] };
}

let before: Record<string, unknown> | null = null;

test.beforeAll(async ({ request }) => {
  await as(request, DANA);
  const { lists: l, base } = await lists(request);
  before = l;
  const other = (i: number) => W(40, `Othername${i}`);
  const next = {
    ...l,
    teams: [...l.teams, { id: T, name: W(60, "Teamnamewithoutspaces"), description: `A team ${URL120} with a long word.` }],
    patterns: [...(l.patterns ?? []), { id: A, name: W(40, "Architecturename"), alsoCalled: [1, 2, 3, 4, 5].map(other), description: `About ${URL120}.` }, ...ARCHES],
    services: [...(l.services ?? []), {
      id: SV, name: W(80, "Servicenamewithoutspaces"), alsoCalled: [6, 7, 8, 9, 10].map(other), summary: `${URL120} and some words after it.`,
      team: T, form: "https://forms.example.com/" + "f".repeat(200), formLabel: W(60, "Buttonwordswithoutspaces"),
      description: `<p>${URL120}</p>`,
    }],
  };
  const put = await request.put(`/api/catalog?base=${base}`, { data: next, headers: CSRF });
  expect(put.ok(), await put.text()).toBeTruthy();
  const pattern = {
    schemaVersion: SV_PROCESS, id: P, title: W(80, "Patterntitlewithoutspaces"), summary: `${URL120} is where it starts.`, owner: T, status: "active",
    patterns: [A, ...ARCHES.map((a) => a.id)].slice(0, 20), estimatedDuration: W(40, "Leadtime"),
    actors: [{ id: "me", name: "You" }, { id: "them", name: W(40, "Participantname") }],
    prerequisites: [{ title: W(120, "Prerequisitetitle"), description: `${URL120}` }],
    steps: [
      { id: "ask", title: W(70, "Steptitlewithoutspaces"), actor: "me", type: "service", service: SV, description: `${URL120} in a step.`, instructions: [URL120], next: [{ to: "check" }] },
      { id: "check", title: W(70, "Decisiontitle"), actor: "them", type: "decision", description: URL120, next: [{ to: "done", label: W(30, "Answerlabel") }, { to: "ask", label: "No" }] },
      { id: "done", title: "Done", actor: "me", type: "task", outcome: W(200, "Outcomewords"), next: [] },
    ],
  };
  const pr = await request.put(`/api/processes/${P}?base=0`, { data: pattern, headers: CSRF });
  expect(pr.ok(), await pr.text()).toBeTruthy();
  const standard = {
    schemaVersion: SV_STANDARD, id: S, title: W(80, "Standardtitlewithoutspaces"), summary: `${URL120} is the rule.`, owner: T, status: "active", scope: `${URL120} in scope.`,
    patterns: [A],
    requirements: [{
      id: "LONGWORDREQ-" + "A".repeat(18), title: W(80, "Requirementname"), level: "must", statement: `${URL120} must hold.`, rationale: URL120,
      guidance: [`${URL120} is how to comply.`], examples: { good: [URL120 + URL120], bad: ["short"] },
      verification: { method: "review", description: W(200, "Checkedby") }, review: { lookFor: [URL120] },
    }],
  };
  const st = await request.put(`/api/standards/${S}?base=0`, { data: standard, headers: CSRF });
  expect(st.ok(), await st.text()).toBeTruthy();
});

test.afterAll(async ({ request }) => {
  await as(request, DANA);
  await request.delete(`/api/processes/${P}`, { headers: CSRF });
  await request.delete(`/api/standards/${S}`, { headers: CSRF });
  if (!before) return;
  const { base } = await lists(request);
  await request.put(`/api/catalog?base=${base}`, { data: before, headers: CSRF });
});

/** What does not fit: the page scrolling sideways, or a named element out of the box that holds it. */
async function outside(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > innerWidth + 1) out.push(`the page is ${root.scrollWidth} px wide in a window of ${innerWidth}`);
    // a box that scrolls sideways on purpose (a code block, a table's frame, a strip) holds what is wider
    const scrolls = (el: Element) => { for (let n: Element | null = el; n; n = n.parentElement) { const o = getComputedStyle(n).overflowX; if ((o === "auto" || o === "scroll") && n !== root && n !== document.body) return true; } return false; };
    const name = (el: Element) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ").filter(Boolean).slice(0, 2).join(".")} “${(el.textContent ?? "").trim().slice(0, 30)}”`;
    const BOXES = ".card, .svc-box, .req, .alert, .doc-head, .group-head, .edit-bar, .step-fields, .cat-detail, .cat-item, .outline-item, .fact, .svc-card, main";
    for (const el of document.querySelectorAll<HTMLElement>("h1, h2, h3, h4, p, li, dd, a, button, select, input, .fact-text, .eb-state, .btn, span")) {
      if (!el.checkVisibility() || el.closest(".sr-only, [aria-hidden=true]") || scrolls(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > innerWidth + 1 && r.left < innerWidth) { out.push(`${name(el)} goes past the window (${Math.round(r.right)})`); continue; }
      const box = el.parentElement?.closest<HTMLElement>(BOXES);
      if (!box) continue;
      const b = box.getBoundingClientRect();
      if (r.right > b.right + 1 || r.left < b.left - 1) out.push(`${name(el)} leaves ${name(box)} (${Math.round(r.left)}–${Math.round(r.right)} in ${Math.round(b.left)}–${Math.round(b.right)})`);
    }
    // what must never be cut: the editing bar's state; a service box's words get a line of their own, never a sliver
    for (const el of document.querySelectorAll<HTMLElement>(".edit-bar .state-pill, .edit-bar .eb-sentence, .edit-bar .eb-saved")) {
      if (el.checkVisibility() && el.scrollWidth > el.clientWidth + 1) out.push(`${name(el)} is cut`);
    }
    for (const words of document.querySelectorAll<HTMLElement>(".svc-box-head > div")) {
      const box = words.closest(".svc-box")!.getBoundingClientRect(), w = words.getBoundingClientRect().width;
      if (words.checkVisibility() && w < Math.min(200, box.width - 60)) out.push(`the words of ${name(words.closest(".svc-box")!)} are squeezed to ${Math.round(w)} px`);
    }
    return [...new Set(out)].slice(0, 8);
  });
}

const PAGES = [
  `/p/${P}/flow`, `/p/${P}/flow/ask`, `/p/${P}/list`, `/p/${P}/skills`, `/p/${P}/edit`, `/p/${P}/edit/ask`,
  `/s/${S}/doc`, `/s/${S}/skills`, `/s/${S}/edit`,
  `/service/${SV}`, "/services", `/team/${T}`, `/architecture/${A}`, `/tools/architectures/${A}`,
  "/patterns", "/standards", "/search?q=Superlongunbrokenword", `/admin/services/${SV}`, `/admin/teams/teams/${T}`,
];

for (const size of [{ width: 390, height: 844 }, { width: 1366, height: 768 }]) {
  test(`at ${size.width} pixels, a 120-character word and the longest names stay inside their boxes and the page never scrolls sideways`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize(size);
    await signIn(page, DANA);
    const problems: string[] = [];
    for (const hash of PAGES) {
      await open(page, hash);
      await expect(page.locator("main, #main").first()).toBeVisible();
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(300);
      for (const p of await outside(page)) problems.push(`${hash}: ${p}`);
    }
    expect(problems).toEqual([]);
  });
}

test("a phone's Skills tab with three versions: the version is capped to its row, what made it wraps, Copy stays in view", async ({ page }) => {
  await signIn(page, DANA);
  const skill = "process-publish-internal-library";
  const before = (await (await page.request.get(`/api/skills/${skill}`)).json()).skill.extra ?? "";
  try {
    // two more versions, made by extra guidance
    for (const text of ["Version demo one.", "Version demo two, with more words."]) {
      const res = await page.request.put(`/api/skills/${skill}/extra`, { data: { extra: text }, headers: CSRF });
      expect(res.ok(), await res.text()).toBeTruthy();
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "/p/publish-internal-library/skills");
    const select = page.locator(".skill-version select");
    await expect(select.locator("option").nth(2)).toBeAttached(); // three versions at least
    await select.selectOption({ index: 2 });
    await expect(page.locator(".skill-source")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await expect(page.locator(".skill-panel").getByRole("button", { name: /^Copy the skill/ })).toBeInViewport();
    // nothing in the toolbar narrower than a word
    const widths = await page.locator(".skill-text-bar > *").evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetParent).map((e) => e.getBoundingClientRect().width));
    for (const w of widths) expect(w).toBeGreaterThan(40);
    expect((await select.boundingBox())!.width).toBeLessThanOrEqual(390 - 32);
  } finally {
    await page.request.put(`/api/skills/${skill}/extra`, { data: { extra: before }, headers: CSRF });
  }
});
