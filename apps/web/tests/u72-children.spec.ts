/**
 * U72 (UI-3b) — Children, the class picture and where a child is. One test per "Done when" line of specs/UI-3b/spec.md.
 * The world (two classes of the test's own, an educator who teaches the first, the signed-in coordinator who sees both) is
 * tests/children-world.ts; the notes, the attention window and the wireframe's cards are in u76-children-wireframe.spec.ts.
 */
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import postgres from "postgres";
import { A, B, NAMES_A, NAMES_B, asEducator, childrenWorld, rowsOf, tableOf } from "./children-world";
import { voiceSwitch } from "./k2-rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
/** A child's name in the list, the way to their page. */
const childLink = (page: Page, name: string) => tableOf(page).getByRole("link", { name, exact: true });
let classA = "";
let classB = "";
let kids: Record<string, string> = {};
let observe: (roll: string, level: number | null, daysAgo: number, outcome?: string, mode?: string) => Promise<void>;

test.beforeAll(async () => {
  ({ classA, classB, kids, observe } = await childrenWorld(sql));
});
test.afterAll(async () => {
  await sql.end();
});

// ADR 0320 (Nimish, 29 Dec 2026): Children opens on the classes, a class on its children, a child on their page. The grouping, the
// "Needs attention" filter and the side window of the list went with it; what a peek shows and how it closes is held on the skill's page
// (u73-teaching-pages.spec.ts, 13).
test("1 · an educator's one class opens at once on its children; a coordinator sees every class as a card", { tag: "@core" }, async ({ browser, page }) => {
  const mine = await asEducator(browser);
  const p = await mine.newPage();
  await p.goto("/children");
  await expect(p).toHaveURL(new RegExp(`/children/${classA}$`));
  await expect(childLink(p, NAMES_A[0])).toBeVisible();
  await expect(p.locator("main")).not.toContainText(NAMES_B[0]);
  await mine.close();
  await page.goto("/children");
  await expect(page.locator(`[data-class="${A}"]`)).toContainText(`${NAMES_A.length} children`);
  await page.locator(`[data-class="${B}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/children/${classB}$`));
  await expect(childLink(page, NAMES_B[0])).toBeVisible();
  await expect(page.locator("main")).not.toContainText(NAMES_A[0]);
  // the address a class's list had before
  await page.goto(`/children?cls=${classA}`);
  await expect(page).toHaveURL(new RegExp(`/children/${classA}$`));
});

test("2 · a class's own list has no Class column; a search over several classes has one", async ({ page }) => {
  await page.goto(`/children/${classA}`);
  await expect(childLink(page, NAMES_A[0])).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Class", exact: true })).toHaveCount(0);
  await page.goto(`/children?q=${encodeURIComponent(NAMES_B[0])}`);
  await expect(page.getByRole("columnheader", { name: "Class", exact: true })).toBeVisible();
});

test("3 · the bar's segments are secure, practising and not seen, sum to the skill count, and none is red", async ({ page }) => {
  await page.goto(`/children/${classA}`);
  const bars = page.locator("[data-doing]");
  const total = (await bars.first().getAttribute("data-doing"))!.split("/").map(Number).reduce((a, b) => a + b, 0);
  expect(total).toBeGreaterThan(0);
  for (const b of await bars.all()) expect((await b.getAttribute("data-doing"))!.split("/").map(Number).reduce((a, c) => a + c, 0)).toBe(total);
  expect(await page.locator(".b-sbar i").evaluateAll((els) => els.map((e) => e.getAttribute("data-state")))).not.toContain("late");
  await expect(page.locator(".b-sbar").first()).toHaveAttribute("aria-label", /secure.*practising.*not seen yet/);
  // and the bar is the way to what it sums up: the child's skills, one press from the class (docs/ux/nav, child-skill)
  await page.getByRole("link", { name: `Skills of ${NAMES_A[0]}` }).click();
  await expect(page).toHaveURL(/\/growth\/[^/]+\?tab=papers$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(new RegExp(NAMES_A[0]));
});

test("4 · a name typed over the classes finds the child in any of them and writes itself into the address; so does a Sr. No.", async ({ page }) => {
  await page.goto("/children");
  const box = page.getByRole("main").getByRole("searchbox");
  await box.fill(NAMES_A[2]);
  await box.press("Enter");
  await expect(page).toHaveURL(/q=/);
  await expect(childLink(page, NAMES_A[2]).first()).toBeVisible();
  for (const row of await rowsOf(page).all()) await expect(row).toContainText(NAMES_A[2]);
  await page.reload();
  await expect(childLink(page, NAMES_A[2]).first()).toBeVisible();
  await box.fill("4");
  await box.press("Enter");
  await expect(tableOf(page).locator(`tr[data-child="${kids[NAMES_A[3]]}"]`)).toBeVisible();
  await box.fill("nobodyhasthisname");
  await box.press("Enter");
  await expect(page.locator("[data-ux=empty]")).toContainText("No child matches");
});

test("5 · where a child is today and the days they were away come from the register, and nothing is said of a day not marked", async ({ page }) => {
  const [{ tenant }] = await sql<{ tenant: string }[]>`select tenant_id as tenant from child where id = ${kids[NAMES_A[0]]}`;
  const mark = (n: number, status: string) => sql`insert into attendance (tenant_id, child_id, on_date, program, status)
    values (${tenant}, ${kids[NAMES_A[n]]}, (now() at time zone 'Asia/Kolkata')::date, 'school', ${status}) on conflict (tenant_id, child_id, on_date, program) do update set status = excluded.status`;
  await mark(0, "present");
  await mark(6, "absent");
  try {
    await page.goto(`/children/${classA}`);
    const cell = async (n: number, name: string) => {
      const at = (await tableOf(page).locator("thead th").allInnerTexts()).findIndex((h) => h.trim().startsWith(name));
      expect(at, name).toBeGreaterThan(-1);
      return tableOf(page).locator(`tr[data-child="${kids[NAMES_A[n]]}"] td`).nth(at);
    };
    await expect(await cell(0, "Today")).toHaveText("Here");
    await expect(await cell(6, "Today")).toHaveText("Away");
    await expect(await cell(8, "Today")).toHaveText(""); // not marked: nothing is claimed
    await expect(await cell(4, "Days away")).toHaveText("1"); // marked absent two days ago (children-world.ts)
    await expect(page.locator("main")).not.toContainText(/present/i);
    // the class's card says the same
    await page.goto("/children");
    await expect(page.locator(`[data-class="${A}"]`)).toContainText("1 here, 1 away today");
  } finally {
    await sql`delete from attendance where child_id = any(${[kids[NAMES_A[0]], kids[NAMES_A[6]]]}::uuid[]) and on_date = (now() at time zone 'Asia/Kolkata')::date`;
  }
});

test("5b · the last note is the newest anyone wrote about the child, and says so when there is none", async ({ page }) => {
  await page.goto(`/children/${classA}`);
  const last = (n: number) => tableOf(page).locator(`tr[data-child="${kids[NAMES_A[n]]}"]`).locator('a[href$="tab=notes"]');
  await expect(last(1)).toHaveText(/^\d{2}-[A-Z][a-z]{2}-\d{4}$/); // ten days ago: its date
  await expect(last(2)).toHaveText(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/); // five days ago: its day
  await expect(last(11)).toHaveText("none yet");
  await last(1).click();
  await expect(page).toHaveURL(new RegExp(`/growth/${kids[NAMES_A[1]]}\\?tab=notes$`));
});

test("6 · a name opens the child's page, and the class is one press back; the tabs show the same class by skill", async ({ page }) => {
  await page.goto(`/children/${classA}`);
  await childLink(page, NAMES_A[0]).click();
  await expect(page).toHaveURL(new RegExp(`/growth/${kids[NAMES_A[0]]}$`)); // a child has one page (ADR 0291)
  await expect(page.locator("h1")).toHaveText(NAMES_A[0]); // the page is the child's: their name is its title (ADR 0279)
  await page.getByRole("main").getByRole("link", { name: "The class", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/children/${classA}$`));
  await page.getByRole("tab", { name: "By skill" }).click();
  await expect(page.locator("h1")).toHaveText(A); // the class's page is named after the class (ADR 0292)
  await page.getByRole("tab", { name: "Children" }).click();
  await expect(childLink(page, NAMES_A[0])).toBeVisible();
});

test("7 · each tag says how many children it leaves, and leaves that many; All is the whole class", async ({ page }) => {
  await page.goto(`/children/${classA}`);
  await expect(childLink(page, NAMES_A[0])).toBeVisible();
  const tags = page.locator('[data-segments="show"] a');
  const want = await tags.evaluateAll((els) => els.map((e) => ({ href: e.getAttribute("href")!, key: e.getAttribute("data-seg")!, n: Number(e.querySelector("b")!.textContent) })));
  expect(want[0]).toMatchObject({ key: "all", n: NAMES_A.length });
  expect(want.map((t) => t.key)).toContain("quiet"); // children nobody has written about for two weeks
  for (const t of want) {
    await page.goto(t.href);
    await expect(page.locator(`[data-seg="${t.key}"]`)).toHaveAttribute("aria-current", "true");
    await expect(rowsOf(page), t.key).toHaveCount(t.n);
  }
});

test("8 · Write a note opens the note form on this class's children alone; Take attendance opens its register", async ({ page }) => {
  await page.goto(`/children/${classA}`);
  await expect(page.getByRole("link", { name: "Take attendance" })).toHaveAttribute("href", `/attendance?class=${classA}`);
  await page.getByRole("link", { name: "Write a note" }).click();
  await expect(page).toHaveURL(new RegExp(`/new/note\\?class=${classA}$`));
  await expect(page.getByRole("main")).toContainText(NAMES_A[0]);
  await expect(page.getByRole("main")).not.toContainText(NAMES_B[0]);
});

test("9 · each row shows the Sr. No. and the first name, no photo, in Sr. No. order", async ({ page }) => {
  await page.goto(`/children/${classA}?view=picture`);
  const rows = page.locator('main table[aria-label$="by Sr. No."] tbody tr[data-roll]');
  await expect(rows).toHaveCount(NAMES_A.length);
  expect(await rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-roll")))).toEqual(NAMES_A.map((_, i) => String(i + 1)));
  await expect(rows.first()).toContainText(NAMES_A[0].split(" ")[0]); // the row is Sr. No. and first name (page charter B5)
  await expect(page.locator("main img")).toHaveCount(0);
});

test("10 · the tiles equal the rows by state; a row with no state is 'not seen yet', never 'not secure'", async ({ page }) => {
  await page.goto(`/children/${classA}?view=picture`);
  const n = (await page.locator("[data-panel=summary] [data-block=StatTile] .b-stat-n").allInnerTexts()).map(Number);
  expect(n.reduce((a, b) => a + b, 0)).toBe(NAMES_A.length);
  const unseen = page.locator('main tr[data-scale="notSeenYet"]');
  await expect(unseen).toHaveCount(n[3]);
  if (n[3]) await expect(unseen.first()).toContainText("not seen yet");
  await expect(page.locator("body")).not.toContainText(/not secure/i);
});

// 11 and 12 (grouping the squares by state, and the clusters) were retired by the page charter's B5 (docs/frontend/page-charter.md): the
// class is one grid in Sr. No. order and the panel's four tiles count it (tests/u87-class-picture.spec.ts).

test("13 · an address by class and Sr. No. opens the child's one page: the title names the child, their Sr. No. under it; no name in the address; no photo", async ({ page }) => {
  await page.goto(`/children/${classA}/1`);
  await expect(page).toHaveURL(new RegExp(`/growth/${kids[NAMES_A[0]]}$`));
  await expect(page.getByTestId("stage").first()).toContainText("Sr. No. 1");
  await expect(page.locator("h1")).toHaveText(NAMES_A[0]);
  expect(page.url()).not.toContain(NAMES_A[0].split(" ")[0]);
  await expect(page.locator("main img")).toHaveCount(0);
});

test("14 · a paper's result and a voice note are on one timeline in date order; a correction names its original", async ({ page }) => {
  const child = kids[NAMES_A[5]];
  const [obs] = await sql<{ id: string }[]>`select id from activity_observation where child_id = ${child} limit 1`;
  if (!obs) await observe("6", 2, 3);
  const [first] = await sql<{ id: string; confirmation_id: string }[]>`select id, confirmation_id from activity_observation where child_id = ${child} and supersedes is null order by observed_at limit 1`;
  const [had] = await sql`select 1 from activity_observation where supersedes = ${first.id}`;
  if (!had) {
    await sql`insert into activity_observation (tenant_id, confirmation_id, activity_code, child_id, class_id, outcome, entry_mode, route, expected_level, reached_level, observed_at, observed_by, confirmed_by, supersedes, reason)
      select tenant_id, gen_random_uuid(), activity_code, child_id, class_id, 'below', entry_mode, route, expected_level, reached_level, observed_at + interval '1 minute', observed_by, confirmed_by, id, 'corrected in a test' from activity_observation where id = ${first.id}`;
  }
  await page.goto(`/children/${classA}/6?tab=notes`);
  const entries = page.locator("[data-block=Timeline] .b-tli");
  await expect(entries.first()).toBeVisible();
  const dates = (await entries.locator(".b-caption").allInnerTexts()).map((d) => Date.parse(d.replace(/-/g, " ")));
  expect(dates).toEqual([...dates].sort((a, b) => a - b));
  await expect(entries.filter({ hasText: "A mark corrected" })).toContainText("replaces the first");
});

test("15 · the graph's nodes equal the skills seen and each node's state equals the table's; the SVG is an image with counts", async ({ page }) => {
  await page.goto(`/children/${classA}/1`);
  const svg = page.locator("[data-block=ChildGraph] svg");
  await expect(svg).toHaveAttribute("role", "img");
  const rows = page.locator('table[aria-label="Where this child is on each skill"] tbody tr');
  const n = await rows.count();
  expect(n).toBeGreaterThan(0);
  await expect(svg).toHaveAttribute("aria-label", new RegExp(`^${n} skills? seen: \\d+ secure, \\d+ practising, \\d+ emerging`));
  await expect(page.locator("[data-block=ChildGraph] [data-node]")).toHaveCount(n);
  const tableStates = await rows.locator("[data-status]").evaluateAll((els) => els.map((e) => (e as HTMLElement).innerText.trim()));
  const nodeStates = await svg.locator("text.b-w").evaluateAll((els) => els.map((e) => e.textContent?.trim()));
  expect([...nodeStates].sort()).toEqual([...tableStates].sort());
});

test("16 · Tab reaches the nodes in the table's order, each 44 px; at 400 the graph is not drawn and the list is", async ({ page }) => {
  await page.goto(`/children/${classA}/1`);
  const svg = page.locator("[data-block=ChildGraph] svg");
  const hrefs = await page.locator("[data-block=ChildGraph] [data-node]").evaluateAll((els) => els.map((e) => e.getAttribute("href")));
  const table = await page.locator('table[aria-label="Where this child is on each skill"] tbody tr td:first-child a').evaluateAll((els) => els.map((e) => e.getAttribute("href")));
  expect(hrefs).toEqual(table); // Tab order is document order: the table's rows, domain then skill
  const reached: string[] = [];
  // the child's name in the title is a link to the child, so the walk starts at the page itself, not from a press on the name;
  // once the page has finished loading its scripts, or a focus set before then is lost and the walk starts at the menu (CI, 22 Dec 2026)
  await page.waitForLoadState("networkidle");
  await expect(page.locator("[data-block=ChildGraph] [data-node]").first()).toBeVisible();
  await page.locator("main").evaluate((m) => {
    m.tabIndex = -1;
    m.focus();
  });
  for (let i = 0; i < 60 && reached.length < hrefs.length; i++) {
    await page.keyboard.press("Tab");
    const at = await page.evaluate(() => (document.activeElement?.hasAttribute("data-node") ? document.activeElement.getAttribute("href") : null));
    if (at) reached.push(at);
  }
  expect(reached, "Tab reaches each node, in the table's order").toEqual(hrefs);
  for (const node of await page.locator("[data-block=ChildGraph] [data-node]").all()) {
    const box = (await node.boundingBox())!;
    // an SVG node drawn at 44 can measure 43.99997 once the graph is scaled to its box (CI, 20 Dec 2026): whole pixels, as
    // tests/educator-screens.ts reads sizes
    expect(Math.round(box.width)).toBeGreaterThanOrEqual(44);
    expect(Math.round(box.height)).toBeGreaterThanOrEqual(44);
  }
  await page.setViewportSize({ width: 400, height: 900 });
  await expect(svg).toBeHidden();
  await expect(page.locator("[data-block=ChildGraph] [data-node]").first()).toBeHidden();
  for (const a of await page.locator('table[aria-label="Where this child is on each skill"] tbody tr td:first-child a').all()) expect((await a.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test("access · an educator never sees a class that is not theirs", { tag: "@core" }, async ({ browser }) => {
  const mine = await asEducator(browser);
  const p = await mine.newPage();
  await p.goto(`/children/${classB}`);
  await expect(p.locator("main")).not.toContainText(NAMES_B[0]);
  const r = await mine.request.post("/api/children/peek", { data: { class: classB, roll: "1" } });
  expect(r.status()).toBe(404);
  await p.goto(`/children/${classB}/1`);
  await expect(p.locator("main")).not.toContainText(NAMES_B[0]);
  await mine.close();
});

test("axe finds nothing serious or critical on the classes, a class, its picture and a child", async ({ page }) => {
  for (const url of ["/children", `/children/${classA}`, `/children/${classA}?view=picture`, `/children/${classA}/1`]) {
    await page.goto(url);
    const found = (await new AxeBuilder({ page }).analyze()).violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(found.map((v) => `${v.id} (${v.nodes.length})`), url).toEqual([]);
  }
});

test("with the educator switch off the three screens say so, show no child, and the peek refuses", async ({ page }) => {
  await voiceSwitch(sql, false);
  try {
    for (const url of ["/children", `/children/${classA}`, `/children/${classA}/1`]) {
      await page.goto(url);
      await expect(page.locator("[data-ux=empty]"), url).toContainText("Voice notes are not switched on.");
      await expect(page.locator("[data-block=ClassGrid], [data-block=ChildGraph], [data-block=DataTable], .b-class"), url).toHaveCount(0);
      await expect(page.locator("main"), url).not.toContainText(NAMES_A[0]);
    }
    const r = await page.request.post("/api/children/peek", { data: { class: classA, roll: "1" } });
    expect(r.status()).toBe(403);
  } finally {
    await voiceSwitch(sql, true);
  }
});
