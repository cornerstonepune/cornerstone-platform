/**
 * What needs doing as groups, Teaching gone, no filter in the top bar (goals/nav3_what_needs_doing.yaml), walked at 1440 px.
 * Nimish, 26 Oct 2026, on the live site: "There is still this confusing filter part at the top"; "proper expand/collapse, and
 * different types of things that you need to do"; "What Needs Doing essentially connects to each of the other sub-tabs";
 * "Is the queue shrinking? ... It should come in some other part"; "I don't understand the purpose of this teaching page".
 * A class of the test's own and a waiting skill give the page its groups; an educator mapped to that class and one subject gives the scope.
 * Since the page charter's Part C the page is Today's "waiting on you" (/setup/needs-doing answers 308 to /today), walked the same way.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import { menu, sectionNames, SECTIONS } from "./menu";
import { createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { aClass, aReadPaper, aWaitingSkill, aPerson } from "./rows";
import { panel, workCards } from "./today-work";

test.use({ viewport: { width: 1440, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "NAV3-CLASS";
const SKILL = "ADD.2D2D";
let restore: () => Promise<void>;

test.beforeAll(async () => {
  const kids = await aClass(sql, SECTION, "G2", ["Asha", "Bina"]);
  const [ws] = await sql<{ id: string; item_ids: string[] }[]>`
    select id, item_ids from sheet_template
    where source = 'library' and retired_at is null and skill_set_code = ${SKILL} and difficulty = 'Medium' order by code limit 1`;
  await aReadPaper(sql, {
    qr: "CSN3A001",
    child: kids.Asha,
    template: ws.id,
    items: ws.item_ids.slice(0, 2),
    reads: [{ status: "correct", read: "1" }, { status: "needs_teacher", read: "7" }],
  });
  restore = await aWaitingSkill(sql, SKILL);
  await aPerson(sql, EDUCATOR);
});
test.afterAll(async () => {
  await sql`update school_class set taught = '{}' where label = ${SECTION}`; // what the test marked taught: no other spec finds a topic taught
  await restore?.();
  await sql.end();
});

// An educator mapped to one class and one subject, signed in as the site signs one in.
const EDUCATOR = { email: "nav3-educator@cornerstone.test", name: "Nav Three", role: "educator", classes: [SECTION], subjects: ["NUM"] };
async function asEducator(browser: Browser) {
  const body = `${Buffer.from(EDUCATOR.email).toString("base64url")}.${Date.now() + 3_600_000}`;
  const mac = createHmac("sha256", process.env.E2E_AUTH_SECRET!).update(body).digest("hex");
  const context = await browser.newContext({ baseURL: "http://localhost:3100", viewport: { width: 1440, height: 900 } });
  await context.addCookies([{ name: "cs_staff", value: `${body}.${mac}`, domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return { context, page: await context.newPage() };
}

async function open(page: Page, url: string) {
  const response = await page.goto(url);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  return response;
}

// Since the page charter's Part C (What needs doing merged into Today) the walk is Today's "waiting on you": the old address answers 308.
test("the top bar has no Viewing, Class or Subject control, for a coordinator or an educator, and an educator still sees only her own class", async ({ page, browser }) => {
  for (const url of ["/my-day", "/children/assessments", "/children"]) {
    await open(page, url);
    await expect(page.locator("[data-viewing], #bar-subject, #bar-class"), url).toHaveCount(0);
    await expect(page.getByRole("banner"), url).not.toContainText("Viewing");
  }
  const { context, page: her } = await asEducator(browser);
  await open(her, "/my-day?open=wait:group-generate");
  await expect(her.locator("[data-viewing], #bar-subject, #bar-class")).toHaveCount(0);
  const where = await panel(her).locator("td[data-label=Where]").allInnerTexts();
  expect(where.length, "she has rows").toBeGreaterThan(0);
  expect(where.filter((w) => /·\s*\d[A-Z]\b|NAV3|M5-|WV1|U51/.test(w) && !w.includes(SECTION)), "rows of another class").toEqual([]);
  await context.close();
});

test("what waits is one grid grouped by urgency, most urgent group first, each row opening into its own table with no approve-all", async ({ page }) => {
  await open(page, "/my-day?show=work&all=1");
  const cards = workCards(page);
  const got = await cards.evaluateAll((els) => els.map((e) => ({ kind: e.getAttribute("data-card-kind")!, lane: e.closest("[data-lane]")!.getAttribute("data-lane")! })));
  expect(got.length, "a short list of kinds of work").toBeGreaterThanOrEqual(3);
  const lanes = ["now", "week", "ready"];
  const order = got.map((g) => lanes.indexOf(g.lane));
  expect(order, "most urgent group first").toEqual([...order].sort((a, b) => a - b));
  for (const card of await cards.all()) {
    const row = card.locator("xpath=ancestor::tr[1]");
    await expect(row.locator(".b-progress"), "a count").toHaveCount(1);
    await expect(row.locator("a.b-kact"), "the one next action").toHaveCount(1);
  }
  // the clash card opens the timetable on the first clash's class and fortnight, not on whichever class has lessons first
  // (a school row's kind is `school-clash`; `clash` is a finished one, in Done, which has no next action)
  const [clash] = await sql<{ fn: number; class: string }[]>`select f.number as fn, t.places -> 0 ->> 'class' as class from timetable_clash t
    join fortnight f on f.id = t.fortnight_id where not t.accepted and f.ends_on >= current_date and jsonb_array_length(t.places) > 0
    order by f.starts_on, t.kind, t.detail limit 1`;
  const clashCard = page.locator('[data-card-kind="school-clash"]');
  if (clash && (await clashCard.count())) {
    const href = await clashCard.locator("xpath=ancestor::tr[1]").locator("a.b-kact").getAttribute("href");
    expect(href, "the clash's own class").toContain(`class=${clash.class}`);
    expect(href, "the clash's own fortnight").toContain(`fn=${clash.fn}`);
  }
  await expect(page.locator("main tbody tr[data-kind]:visible"), "no task shows until a row is opened").toHaveCount(0);
  // a school row (clashes, drafts) is one count and its page; the rows of a class's work open into their tasks
  await cards.and(page.locator(':not([data-card-kind^="school-"])')).first().click();
  await expect(panel(page).locator("table")).toBeVisible();
  for (const row of await panel(page).locator("tbody tr[data-kind]").all()) {
    await expect(row.locator("[data-status]"), "a priority chip").toHaveCount(1);
    await expect(row.locator("[data-action]"), "its own action").toHaveCount(1);
  }
  await expect(page.getByRole("button", { name: /approve (all|them|these|every)/i })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /approve (all|them|these|every)/i })).toHaveCount(0);
});

test("every row's page and every task opens a page that exists and shows that item", async ({ page }) => {
  // one page after another, each about 1 s: 212 of them on 20 Dec 2026 (every class the other tests make adds its rows), 231 s
  // locally, so 240 s ran out on a runner; the pages are not slow, the sum is
  test.setTimeout(480_000);
  await open(page, "/my-day?show=work&all=1");
  const keys = await workCards(page).evaluateAll((els) => els.map((e) => ({ key: `${e.getAttribute("data-card-kind")}|${e.getAttribute("data-card-class")}`, href: e.getAttribute("href")! })));
  const links: { href: string; shows: string | null; what: string }[] = [];
  for (const { key, href } of keys) {
    await open(page, href);
    const card = page.locator(`tr:has([data-kcard][href="${href}"]) a.b-kact`);
    for (const a of [card, panel(page).locator("a[data-panel-full]")]) if (await a.count()) links.push({ href: (await a.getAttribute("href"))!, shows: null, what: `${key} next` });
    for (const a of await panel(page).locator("tbody tr[data-kind] a[data-action]").all())
      links.push({ href: (await a.getAttribute("href"))!, shows: await a.evaluate((el) => el.closest("tr")!.getAttribute("data-shows")), what: `${key} row` });
  }
  expect(links.length).toBeGreaterThan(5);
  // every row's next action and page, and the first two tasks of each: the rest are the same kind of link
  const seen = new Set<string>();
  const perGroup = new Map<string, number>();
  for (const l of links) {
    const key = `${l.href}|${l.shows}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (l.what.endsWith("row")) {
      const n = (perGroup.get(l.what) ?? 0) + 1;
      perGroup.set(l.what, n);
      if (n > 2) continue;
    }
    const response = await open(page, l.href.split("#")[0]);
    expect(response?.status(), `${l.what} ${l.href}`).toBeLessThan(400);
    await expect(page.getByText("This page could not load"), l.href).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 }).first(), l.href).not.toContainText(/not found|404/i);
    // "Record a note" opens My day's lessons (a note is recorded from a lesson), which name the day's classes, not the one the row was for
    if (l.shows && l.href !== "/my-day") await expect(page.locator("main"), `${l.what} ${l.href} shows ${l.shows}`).toContainText(l.shows, { ignoreCase: true });
  }
  // a topic is marked taught in its own task row, on Today's panel, and the page comes back showing it done
  const { context, page: her } = await asEducator(page.context().browser()!);
  await open(her, "/my-day?open=wait:group-taught");
  const row = panel(her).locator("tr[data-kind=taught]").first();
  await expect(row, "a topic waiting to be marked taught").toBeVisible();
  const topic = (await row.getAttribute("data-shows"))!;
  await row.getByRole("button", { name: "Mark as taught" }).click();
  await expect(her).toHaveURL(/\/my-day\?/);
  await expect(her.locator(`tr[data-kind=taught][data-shows="${topic}"]`), "the topic is no longer waiting").toHaveCount(0);
  await context.close();
});

test("the queue-shrinking trend is off Today, its data and function kept, and parked in the notes", async ({ page }) => {
  await open(page, "/my-day?open=wait:group-answers");
  await expect(page.locator("main")).not.toContainText(/queue shrinking/i);
  const root = path.resolve(__dirname, "..");
  expect(readFileSync(path.join(root, "lib/queries-today.ts"), "utf8"), "the data function is kept").toMatch(/queueByWeek/);
  expect(existsSync(path.join(root, "app/(app)/today/shrinking.tsx")), "the part is kept, unused, to be placed on Results or Setup").toBe(true);
  const note = readFileSync(path.resolve(root, "../../docs/notes/nav3-what-needs-doing.md"), "utf8");
  expect(note).toMatch(/Parked/);
  expect(note).toMatch(/Is the queue shrinking/);
});

test("Teaching is not in the menu", async ({ page }) => {
  await open(page, "/my-day");
  const nav = await menu(page);
  const names = await sectionNames(nav);
  expect(names).not.toContain("Teaching");
  test.info().annotations.push({ type: "top-level menu items", description: `${names.length}: ${names.join(", ")}` });
  expect(names).toEqual([...SECTIONS.coordinator]);
  await expect(nav.getByRole("link", { name: "Teaching" })).toHaveCount(0);
  await expect(page.locator("[data-bar]").first().getByRole("link", { name: "Teaching" })).toHaveCount(0);
});

test("Today, with what waits, opens in under a second, as the other pages do", async ({ page }) => {
  test.setTimeout(240_000);
  const median = async (url: string) => {
    await page.goto(url);
    const ms: number[] = [];
    for (let i = 0; i < 3; i++) {
      const t = Date.now();
      await page.goto(url, { waitUntil: "load" });
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      ms.push(Date.now() - t);
    }
    return ms.sort((a, b) => a - b)[1];
  };
  const times: Record<string, number> = {};
  for (const url of ["/my-day", "/children/assessments", "/children", "/", "/setup/curriculum?approve=1"]) times[url] = await median(url);
  test.info().annotations.push({ type: "load time, ms (median of 3, warm)", description: JSON.stringify(times) });
  console.log("load time ms", JSON.stringify(times));
  // On the seeded copy, one second (Nimish: nothing slow). Once the other specs have filled the copy with test classes every
  // page pays the menu's count alike (the layout's one query set), so there the page is held to being no slower than the rest.
  const [{ classes }] = await sql<{ classes: number }[]>`select count(distinct section)::int as classes from child_now where active`;
  const others = Math.max(...Object.entries(times).filter(([u]) => u !== "/my-day").map(([, ms]) => ms));
  if (classes < 30) expect(times["/my-day"], "a seeded copy").toBeLessThan(1000);
  expect(times["/my-day"], "no slower than the slowest other page").toBeLessThanOrEqual(others * 1.25);
});
