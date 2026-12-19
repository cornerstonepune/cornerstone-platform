/**
 * U268 — a child's page in four tabs (ADR 0268, console by role B3). Checks, never layout:
 *   1 the row is Overview, Learning, Notes, Reports; Learning opens on Papers with Next checks and Objective map as parts; Reports opens on
 *     the Report card with Parent report as a part; every old address still opens its view
 *   2 the header carries "Add a note", the attendance chip and "Edit grade and class"; a note added from the header is on Notes, and three
 *     notes of one theme on two days show on Overview under "What adults saw"
 *   3 an answer waiting for a person is a banner with Check on every view, the Objective map, Report card and Parent report included;
 *     Check opens the answers; with none waiting there is no banner
 *   4 every view carries the same "Add a note" button, and a note added from the Report card is on Notes
 * A class of the spec's own (U268-TABS, Grade 2), one made-up child; notes and papers written for it, taken out after.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { randomBytes } from "node:crypto";
import { FAKE_FIRST_NAMES } from "./fake-names";
import { aClass, aReadPaper } from "./rows";

test.use({ viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const SECTION = "U268-TABS";
const NAME = FAKE_FIRST_NAMES[3];
let child = "";

const forget = async () => {
  await sql`alter table pii.observation disable trigger observation_kept`;
  await sql`delete from pii.observation where child_id = ${child} and supersedes is not null`;
  await sql`delete from pii.observation where child_id = ${child}`;
  await sql`alter table pii.observation enable trigger observation_kept`;
  // test 3's answer is rejected, as a misread one is, so the next run starts with nothing waiting
  await sql`update item_result r set state = 'rejected' from capture c join sheet_instance s on s.id = c.sheet_instance_id
            where r.capture_id = c.id and s.child_id = ${child} and r.state = 'candidate'`;
};

test.beforeAll(async () => {
  child = (await aClass(sql, SECTION, "G2", [NAME]))[NAME];
  await forget();
});
test.afterAll(async () => {
  await forget();
  await sql.end();
});

const tabs = (page: Page) => page.locator("[data-child-tabs]");
const parts = (page: Page) => page.locator("[data-child-parts]");
// the tab whose view is open: "page" when the tab is the view itself, "true" when one of its parts is (only one link says "page")
const lit = (page: Page) => tabs(page).locator("[aria-current]");

test("1. four tabs, two with parts, and every old address still opens its view", async ({ page }) => {
  await page.goto(`/growth/${child}`);
  await expect(tabs(page).getByRole("link")).toHaveText(["Overview", "Learning", "Notes", /^Reports/]);
  await expect(lit(page)).toHaveText("Overview");
  await expect(parts(page)).toHaveCount(0);

  await tabs(page).getByRole("link", { name: "Learning" }).click();
  await expect(page).toHaveURL(new RegExp(`/growth/${child}\\?tab=papers$`));
  await expect(lit(page)).toHaveText("Learning");
  await expect(parts(page).getByRole("link")).toHaveText([/^Papers/, /^Next checks/, "Objective map"]);
  await expect(parts(page).locator("[aria-current=page]")).toHaveText(/^Papers/);

  await parts(page).getByRole("link", { name: /^Next checks/ }).click();
  await expect(page).toHaveURL(/tab=checks$/);
  await expect(lit(page)).toHaveText("Learning");
  await parts(page).getByRole("link", { name: "Objective map" }).click();
  await expect(page).toHaveURL(new RegExp(`/growth/${child}/map$`));
  await expect(lit(page)).toHaveText("Learning");

  await tabs(page).getByRole("link", { name: /^Reports/ }).click();
  await expect(page).toHaveURL(new RegExp(`/growth/${child}/report$`));
  await expect(parts(page).getByRole("link")).toHaveText(["Report card", /^Parent report/]);
  await parts(page).getByRole("link", { name: /^Parent report/ }).click();
  await expect(page).toHaveURL(new RegExp(`/growth/${child}/parent$`));
  await expect(lit(page)).toHaveText(/^Reports/);

  // the old keys: ?tab=learning and ?tab=reports open their tab; attendance, grade and class, to check and the home assessment open their
  // view with no tab lit
  await page.goto(`/growth/${child}?tab=learning`);
  await expect(lit(page)).toHaveText("Learning");
  await page.goto(`/growth/${child}?tab=reports`);
  await expect(page).toHaveURL(new RegExp(`/growth/${child}/report$`));
  const main = page.getByRole("main");
  for (const [old, shows] of [
    ["attendance", main.getByRole("region", { name: "Attendance" })],
    ["class", main.locator("#grade-class")],
    ["tocheck", main.getByText("No answer is waiting for you.")],
    ["home", main.getByText(/nothing to build a home assessment from/)],
  ] as const) {
    await page.goto(`/growth/${child}?tab=${old}`);
    await expect(lit(page)).toHaveCount(0);
    await expect(shows, `?tab=${old} opens its view`).toBeVisible();
  }
  await page.goto(`/growth/${child}?tab=notes`);
  await expect(lit(page)).toHaveText("Notes");
});

async function note(page: Page, day: string, words: string) {
  await page.getByRole("button", { name: "Add a note" }).click();
  const box = page.getByRole("dialog");
  await expect(box).toContainText("Photos cannot be added yet");
  await box.getByLabel("Area").selectOption({ label: "Self-control" });
  await box.getByLabel("Theme (optional)").selectOption({ label: "Pushes in or grabs" });
  await box.locator("input[data-obs-signal=amber]").check();
  await box.getByLabel("What you saw").fill(words);
  await box.getByLabel("Day").fill(day);
  await box.getByRole("button", { name: "Save observation" }).click();
  await expect(box).toBeHidden();
}

test("2. the header: a note from any tab lands on Notes; a pattern shows on Overview", async ({ page }) => {
  await page.goto(`/growth/${child}`);
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: "Edit grade and class" })).toHaveAttribute("href", `/growth/${child}?tab=class`);
  // no "What adults saw" before any note
  await expect(main.getByRole("region", { name: "What adults saw" })).toHaveCount(0);
  const [{ today }] = await sql<{ today: string }[]>`select to_char(current_date, 'YYYY-MM-DD') as today`;
  const [{ before }] = await sql<{ before: string }[]>`select to_char(current_date - 2, 'YYYY-MM-DD') as before`;
  await note(page, before, "Pushed ahead at the water tap");
  await page.goto(`/growth/${child}?tab=papers`); // the header is the same on every tab
  await note(page, today, "Grabbed the blue crayon");
  await note(page, today, "Pushed into the lunch line");
  await page.goto(`/growth/${child}?tab=notes`);
  await expect(page.locator("main table tbody tr")).toHaveCount(3);
  await page.goto(`/growth/${child}`);
  const saw = main.getByRole("region", { name: "What adults saw" });
  await expect(saw).toContainText("3 notes");
  await expect(saw.locator("[data-finding=support]")).toContainText("3 notes on 2 days");
  await saw.getByRole("link", { name: "Every note" }).click();
  await expect(page).toHaveURL(/tab=notes$/);
});

test("3. an answer waiting for a person is a banner with Check on every tab", async ({ page }) => {
  await page.goto(`/growth/${child}`);
  await expect(page.locator("[data-to-check]")).toHaveCount(0);
  const [ws] = await sql<{ id: string; item_ids: string[] }[]>`
    select t.id, t.item_ids from sheet_template t where t.source = 'library' and t.retired_at is null and t.band = 'G2' and cardinality(t.item_ids) >= 1 order by t.code limit 1`;
  await aReadPaper(sql, { qr: `CS${randomBytes(3).toString("hex").toUpperCase()}`, child, template: ws.id, items: ws.item_ids.slice(0, 1), reads: [{ status: "needs_teacher", read: "7" }] });
  for (const at of ["", "?tab=notes", "?tab=papers", "/map", "/report", "/parent"]) {
    await page.goto(`/growth/${child}${at}`);
    const banner = page.locator("[data-to-check]");
    await expect(banner.getByRole("link", { name: "Check" }), at || "Overview").toHaveAttribute("href", `/growth/${child}?tab=tocheck`);
    // the Report card says it in its own line (what the card counts); every other view the same words
    if (at !== "/report") await expect(banner).toContainText("1 answer to check");
  }
  await page.locator("[data-to-check]").getByRole("link", { name: "Check" }).click();
  await expect(page).toHaveURL(/tab=tocheck$/);
  await expect(page.getByRole("main").getByRole("region", { name: "Answers to check", exact: true })).toBeVisible();
  await expect(page.locator("[data-to-check]")).toHaveCount(0); // the answers themselves, not a banner pointing at them
});

test("4. every view has the same Add a note button, and a note from the Report card lands on Notes", async ({ page }) => {
  for (const at of ["", "?tab=papers", "?tab=checks", "?tab=notes", "/map", "/report", "/parent"]) {
    await page.goto(`/growth/${child}${at}`);
    await expect(page.locator("[data-add-note]"), at || "Overview").toHaveCount(1);
  }
  const [{ today }] = await sql<{ today: string }[]>`select to_char(current_date, 'YYYY-MM-DD') as today`;
  await page.goto(`/growth/${child}/report`);
  await note(page, today, "Waited for a turn at the reading corner");
  await page.goto(`/growth/${child}?tab=notes`);
  await expect(page.getByRole("main")).toContainText("Waited for a turn at the reading corner");
});
