/**
 * U49 — one role for now (goals/ux9c-one-role.yaml). Nimish, 2026-10-22: "Achal sir is the educator coordinator right
 * now. Just keep all the features available for both educators and coordinators for now. As we become bigger, we'll
 * have that bifurcation, so don't differentiate that."
 *
 * An educator of one class of the test's own, and the coordinator (the suite's own sign-in), open the same pages: every
 * page the menu, Today and the class pages lead to, another class's and its child's among them. On each, every action
 * the coordinator is offered — each button, link, field and column, whether a section is open or folded — the educator
 * is offered too, and no page refuses them. Their own class and grade are where pages open; "Every class" in the
 * bar at the top, one choice, shows every class as the coordinator sees them, and that is what is compared.
 */
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import postgres from "postgres";
import { TEST_STAFF } from "./global-setup";
import { aClass, aWaitingSkill, aPerson, forgetPerson } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const MINE = "U49-MINE";
const OTHER = "U49-OTHER";
// mapped to every class there is, so the same pages hold the same classes as the coordinator's (since 27 Oct 2026 an educator
// sees the classes they are mapped to: goals/own_who_sees_answers.yaml): the test is about what is offered, not the data
const EDUCATOR = { email: "u49-educator@cornerstone.test", name: "U49 Educator", role: "educator", classes: [] as string[] };
const PASSWORD = "u49-a-long-test-password";
let pages: string[] = [];
let educator: Page;
let setAside: string[] = [];

test.beforeAll(async ({ browser }) => {
  // the test is about what is offered, not what other specs left: a voice note waiting for the coordinator (the suite's own sign-in holds the
  // classes those specs used) would be a link on Today that an educator of other classes is rightly not offered (as u95 does, k2-rows noNotesWaiting)
  await sql`update pii.educator_note set status = 'left_unconfirmed' where status in ('received', 'drafted')`;
  // the children of a class made in another school year (k2-rows) are set aside for this one's run: the access fixture gives an educator the class of a
  // label *this* year, so such a class is one the coordinator is shown and no educator can be given, and the two would differ by data and not by what is
  // offered. They come back in afterAll. Every other class is the educator's, as below.
  const away = await sql<{ id: string }[]>`
    update child set active = false
    where active and id in (
      select k.id from child_now k join school_class sc on sc.id = k.class_id join academic_year ay on ay.id = sc.academic_year_id
      -- this school year as the fixture reckons it: the one that began on the last 1 April
      where ay.starts_on <> make_date(extract(year from internal.school_day(sc.tenant_id, now()) - interval '3 months')::int, 4, 1))
    returning id`;
  setAside = away.map((r) => r.id);
  await aClass(sql, MINE, "G2", ["Ira", "Jai"]);
  const other = await aClass(sql, OTHER, "G3", ["Kavi", "Lata"]);
  EDUCATOR.classes = (await sql<{ section: string }[]>`select distinct section from child_now where active order by 1`).map((r) => r.section);
  await aPerson(sql, { ...EDUCATOR, password: PASSWORD });
  const [{ code: draft }] = await sql<{ code: string }[]>`select code from skill order by status = 'ratified', code limit 1`;
  // another class's class picture is /children/<its id>
  const [{ id: otherId }] = await sql<{ id: string }[]>`select id from school_class where label = ${OTHER} limit 1`;
  pages = [
    // a page that opens on the person's own grade is compared at "Every grade", its one tap
    "/", "/children/assessments?grade=G2&status=all", "/children", `/children/${otherId}?view=topic`, "/setup/curriculum", "/library?grade=all", "/worksheets/taxonomy", "/setup/curriculum?approve=1",
    `/setup/skill-sets/${draft}`, "/children/assessments?view=reading", "/make", `/make/${OTHER}`, "/children/assessments?status=print", "/children/reports",
    `/children/${otherId}?view=matrix`, `/growth/${other.Kavi}`, `/growth/${other.Kavi}/report`, "/setup/how-it-works",
  ];
  educator = await asEducator(browser);
});
test.afterAll(async () => {
  await educator?.context().close();
  await forgetPerson(sql, EDUCATOR.email);
  if (setAside.length) await sql`update child set active = true where id = any(${setAside}::uuid[])`;
  await sql.end();
});

async function asEducator(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext({ storageState: { cookies: [], origins: [] } })).newPage();
  await page.goto("/login");
  await page.getByLabel("School email").fill(EDUCATOR.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).toHaveURL(/\/my-day$/);
  return page;
}

/** One folded toggle opened, and the page read only once it says so. A toggle may be a link that opens its row by loading
 *  the page again (an assessment's row on the old Papers list): a click returns before that page arrives, so reading straight after it
 *  read one person's page open and the other's still folded, by however fast each load was (2026-11-05, CI browser shard
 *  3). Its own state is the ready signal: the same toggle, by its words, now `aria-expanded=true`. */
async function unfold(page: Page, toggle: Locator) {
  // its marker (▸ folded, ▾ open) is the one part of its words that changes
  const words = ((await toggle.textContent().catch(() => null)) ?? "").replace(/^\s*[▸▾]/, "").trim();
  const own = await toggle.elementHandle().catch(() => null);
  if (!(await toggle.click().then(() => true, () => false)) || !words) return;
  // a table's fold (components/table-fold.tsx) has no closing toggle: its "Show them" goes once its rows are shown, which is its signal
  const opened = page.locator("main [aria-expanded=true]").filter({ hasText: words });
  await expect.poll(async () => (await opened.count()) > 0 || !(await own?.evaluate((e) => e.isConnected && !!(e as HTMLElement).offsetParent).catch(() => false))).toBe(true);
  await page.waitForLoadState("networkidle");
}

/** Every action a page offers, open or folded: buttons, links (by where they go), fields and table columns. The
 *  account's own line (whose classes the menu says) is the person's, not an action. */
async function offered(page: Page, at: string, name: string): Promise<{ refused: boolean; actions: string[] }> {
  await page.goto(at);
  await page.waitForLoadState("networkidle");
  // every section folded open, so what a tap would show is counted: details, and toggles a page draws itself
  // Each toggle is unfolded once, by its words: a toggle that opens its row by loading the page again shows the page with
  // that row open and the others folded, so a second pass would load every one of them again for nothing (a page of ten
  // rows was thirty loads, and the rows other specs leave behind multiply them).
  const unfolded = new Set<string>();
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => document.querySelectorAll("main details:not([open])").forEach((d) => d.setAttribute("open", "")));
    const closed = page.locator("main [aria-expanded=false]");
    for (;;) {
      const next = (await closed.allTextContents()).findIndex((t) => !unfolded.has(t.replace(/^\s*[▸▾]/, "").trim()));
      if (next < 0) break;
      unfolded.add(((await closed.nth(next).textContent()) ?? "").replace(/^\s*[▸▾]/, "").trim());
      await unfold(page, closed.nth(next));
    }
  }
  return page.evaluate((name) => {
    // an action said in the person's own name ("as U49 Educator") is the same action for each of them
    const words = (e: Element) => (e.getAttribute("aria-label") ?? e.textContent ?? "").replace(/\s+/g, " ").trim().replaceAll(name, "<person>").replace(/^[▸▾]/, "").replace(/\s*(none|\d[\d,]*)$/, "");  // a section's summary carries its live count ("Papers to assess 4"): the words are the action, the count is the school's
    const out = new Set<string>();
    // the one exception to "don't differentiate": a child's "Grade and class" is the coordinator's alone (Nimish, 27 Oct 2026,
    // goals/mov_move_a_child.yaml; its own spec, u70, proves what a teacher is and is not given there)
    const counted = (e: Element) => !e.closest("#grade-class");
    document.querySelectorAll("main button, main [role=button], main summary").forEach((e) => counted(e) && out.add(`button: ${words(e)}`));
    document.querySelectorAll("a[href]").forEach((e) => counted(e) && out.add(`link: ${new URL((e as HTMLAnchorElement).href).pathname}`));
    document.querySelectorAll("main input:not([type=hidden]), main select, main textarea").forEach((e) =>
      counted(e) && out.add(`field: ${e.getAttribute("name") ?? e.getAttribute("aria-label") ?? ""}`),
    );
    document.querySelectorAll("main th").forEach((e) => out.add(`column: ${words(e)}`));
    const text = document.querySelector("main")?.textContent ?? "";
    return { refused: /not one of your classes|is not yours to take|the coordinator approves/i.test(text), actions: [...out].sort() };
  }, name);
}

// One test to a page, in order: a page of many toggles reloads once per toggle, and the rows other specs leave behind
// multiply them, so the whole walk in one test took longer than any one test may (it ran after ~200 specs in CI). The
// two people are read one after the other, never together: the page's counts are heavy and two at once ran the
// database past its eight seconds. The names are the pages' own, the addresses those made in `beforeAll`.
const NAMES = [
  "/", "/children/assessments", "/children", "another class by topic", "/setup/curriculum", "/library", "/worksheets/taxonomy", "/setup/curriculum?approve=1",
  "a skill waiting", "/children/assessments?view=reading", "/make", "/make of another class", "/children/assessments?status=print", "/children/reports",
  "another class's matrix", "a child of another class", "that child's report", "/setup/how-it-works",
];
const walked: string[] = [];
test.describe("an educator reaches every page and every action the coordinator does", () => {
  NAMES.forEach((name, n) => {
    test(`${name}`, async ({ page }) => {
      test.setTimeout(300_000);
      expect(pages.length, "the pages made in beforeAll are the pages named here").toBe(NAMES.length);
      const at = pages[n];
      const theirs = await offered(page, at, TEST_STAFF.name);
      const mine = await offered(educator, at, EDUCATOR.name);
      // a page's own words may name the coordinator (the map does); a refusal is one the coordinator is not given
      expect(mine.refused, `${at} refuses an educator`).toBe(theirs.refused);
      // what the school's access rule keeps from an educator by name: consent is the coordinator's alone to see (CP-3: the educators'
      // group has reach "none" on consent), so the Reports screen draws its Consent column for the coordinator only
      const KEPT_BY_ACCESS_RULE = at === "/children/reports" ? new Set(["column: Consent missing"]) : new Set<string>();
      // Stock is in the menu only for a person who keeps a store (CP-82, lib/menu.ts keepsStore): a coordinator keeps every campus's, an educator none
      KEPT_BY_ACCESS_RULE.add("link: /stock");
      // Notices is in the menu only for a person with the right `notices` (ADR 0193): an educator has it not
      KEPT_BY_ACCESS_RULE.add("link: /notices");
      // Fees, Daycare and clubs, and Families are in the menu only for a role with those rights (ADR 0174: each role a set of
      // switches; the office and the coordinator have them, an educator not)
      for (const k of ["link: /fees", "link: /fees/care", "link: /setup/families"]) KEPT_BY_ACCESS_RULE.add(k);
      // Today's Notes block is drawn only where the person's own notes read answered (a figure is never guessed); when an educator's read is down the block is
      // absent for that person, and so is its one link: the same block, not a different offer
      if (at === "/" && !mine.actions.includes("button: Notes to confirm")) for (const k of ["button: Notes to confirm", "link: /notes"]) KEPT_BY_ACCESS_RULE.add(k);
      // the Notes block opens the notes by a link only while a note waits: an educator with none has the block and no link
      if (at === "/") KEPT_BY_ACCESS_RULE.add("link: /notes");
      // Work (the menu's Events) is open only to the roles its pilot switch names (ADR 0260, config work.on: owner, founder, coordinator,
      // head), and naming the school's Wi-Fi is School setup's (ADR 0239, my-day/checkin.tsx mayNameWifi): neither is an educator's
      KEPT_BY_ACCESS_RULE.add("link: /work");
      // Staff in the menu is for whoever has `families` (the staff list is that right's), and New's Message to staff opens chat, which is Work's (ADR 0293)
      for (const k of ["link: /setup/staff", "link: /work/chat"]) KEPT_BY_ACCESS_RULE.add(k);
      if (at === "/") KEPT_BY_ACCESS_RULE.add("button: This is the school's Wi-Fi");
      // the same switch on My day itself since its tabs went (ADR 0339): adding a job is Work's (work.on), the assistant's box its own pilot's (work.ask). A family's page
      // behind a line of the one list is the `families` right's, as its menu line above
      if (at === "/") for (const k of ["button: Add a job", "button: Ask", "button: Ask by voice", "field: question", "link: /work/ask", ...theirs.actions.filter((a) => a.startsWith("link: /setup/families/"))]) KEPT_BY_ACCESS_RULE.add(k);
      // Today's day table is the person's own lessons (My day): a coordinator who teaches today has periods, the educator made here
      // none, so its columns, its Prepare and its period links are their day, not an offer kept from an educator
      const ownDay = (a: string) =>
        at === "/" && (a.startsWith("link: /period/") || ["button: Prepare", "column: Class", "column: Lesson", "column: Next", "column: Subject", "column: Taught", "column: Time"].includes(a));
      expect(theirs.actions.filter((a) => !mine.actions.includes(a) && !KEPT_BY_ACCESS_RULE.has(a) && !ownDay(a)), `on ${at}, offered to the coordinator only`).toEqual([]);
      walked.push(name);
    });
  });
});

// the sentence goals/ux9c-one-role.yaml says, kept as one test: it holds when every page above was walked and none failed
test("an educator reaches every page and every action the coordinator does", () => {
  expect(walked).toEqual(NAMES);
});

test("an educator takes a decision once the coordinator's alone: approving a skill", async ({ browser }) => {
  // a skill waiting for approval (`aWaitingSkill`), put back as it was after
  const [waiting] = await sql<{ code: string }[]>`select code from skill order by code limit 1`;
  const putBack = await aWaitingSkill(sql, waiting.code);
  const educator = await asEducator(browser);
  try {
    // the skills waiting are on Skills to approve (Today never lists them, specs/UI-7 #3)
    await educator.goto("/setup/curriculum?approve=1");
    await expect(educator.getByRole("main")).toContainText("Skills to approve");
    await expect(educator.getByRole("contentinfo").getByRole("link", { name: "How it works" }), "the engineering map is theirs too").toBeVisible();
    await educator.goto(`/setup/skill-sets/${waiting.code}`);
    await expect(educator.getByRole("button", { name: /^Approve, as / })).toBeVisible();
    await educator.goto("/setup/curriculum?approve=1");
    await expect(educator.getByRole("main")).not.toContainText("The coordinator approves the skills");
  } finally {
    await educator.context().close();
    await putBack();
  }
});
