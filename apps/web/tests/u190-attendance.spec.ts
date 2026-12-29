/**
 * U190 — Attendance, /attendance (ADR 0190). Never layout. The checks:
 *   1 the rail lists "Attendance" in the Teaching group; the old /children/register sends the browser to /attendance
 *   2 Overview: the run's class is a row of "Classes" with its term percent;
 *     (5 + 1 present of 5 + 4 marked days = 66.7%; the third child, never marked, counts nowhere) a child away three school days running is
 *     under "Children to watch" with the reason in words, and the name is a link to the child's page (EntityLink)
 *   3 Children: the child's row reads present, absent and the percent of marked days; a day nobody marked is counted
 *     apart, never as an absence
 *   4 "Load attendance report" takes the school's .xlsx, shows the dry run (rows, not loaded by row number and reason,
 *     never a name), and writes nothing until "Load" is pressed
 *   5 an educator sees only their own classes on the overview (@core)
 *   6 "Load N rows" after the check loads the file that was checked (React clears a form's file box after its action ran,
 *     so the file must be kept, not read again from the box: Nimish, 9 Dec, "Choose the school's attendance export first")
 *   7 Today's register on a day with no register taken shows the gate file's counts in their own columns, and nobody under
 *     "Away, and not told" (ADR 0190 item 10)
 * The class is the run's own with the fake names; its report rows are written straight into `attendance` for past
 * November school days and removed after. The upload's one name matches no child, so the dry run reports it.
 */
import path from "node:path";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { FAKE_CHILDREN } from "./fake-names";
import { EDUCATOR, inventoryRows, OTHER, SECTION, signedInAs, type Rows } from "./inventory-fixtures";
import { aClass, teaches } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U190${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const CLASS = `A${TAG.slice(4)}`;
const NAMES = FAKE_CHILDREN.slice(5, 8) as unknown as string[];
const STEADY = NAMES[0];
const AWAY = NAMES[1];
let rows: Rows;
let kids: Record<string, string>;
// Mon 2 to Fri 6 Nov 2026: STEADY here every day; AWAY here Monday, then away Tuesday to Thursday, Friday unmarked.
const WEEK = ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06"];

test.beforeAll(async () => {
  rows = await inventoryRows(sql);
  kids = await aClass(sql, CLASS, "G2", NAMES);
  await teaches(sql, EDUCATOR.email, [SECTION, CLASS]);
  const [{ t }] = await sql<{ t: string }[]>`select tenant_id as t from child where id = ${kids[STEADY]}`;
  const day = (child: string, on: string, status: string) =>
    sql`insert into attendance (tenant_id, child_id, on_date, program, status, in_time)
        values (${t}, ${child}, ${on}::date, 'Grade 2', ${status}, ${status === "present" ? "09:00" : null})
        on conflict do nothing`;
  for (const on of WEEK) await day(kids[STEADY], on, "present");
  await day(kids[AWAY], WEEK[0], "present");
  for (const on of WEEK.slice(1, 4)) await day(kids[AWAY], on, "absent");
});
test.afterAll(async () => {
  await teaches(sql, EDUCATOR.email, [SECTION]);
  await sql`delete from attendance where child_id in ${sql(Object.values(kids))}`;
  await sql`update child set active = false where id in ${sql(Object.values(kids))}`;
  await sql.end();
});

const span = "from=2026-11-01&to=2026-11-30";

test("1. Attendance is a line of the Teaching group and the old register address leads to it", async ({ page }) => {
  await page.goto("/children/register");
  await expect(page).toHaveURL(/\/attendance/);
  await expect(page.getByRole("heading", { level: 1, name: "Attendance" })).toBeVisible();
  const rail = page.locator("nav[data-rail]");
  await expect(rail.getByRole("link", { name: "Attendance" })).toHaveCount(1);
  await expect(rail.getByRole("link", { name: "Register" })).toHaveCount(0);
});

test("2. the overview lists the class with its percent, and the child away three days running under Children to watch, linked", async ({ page }) => {
  await page.goto(`/attendance?tab=overview&${span}`);
  const classes = page.getByRole("region", { name: "Classes" });
  await expect(classes.getByRole("row").filter({ hasText: CLASS })).toContainText("66.7%");
  // one list at a time (live sweep, 10 Dec): the "Everyone to watch" tag lists the children to watch in place of the classes
  await expect(page.getByRole("region", { name: "Children to watch" })).toHaveCount(0);
  await page.locator("[data-segments='why']").getByRole("link", { name: /^Everyone to watch/ }).click();
  await expect(classes).toHaveCount(0);
  await expect(page, "the tag keeps the dates chosen").toHaveURL(/from=2026-11-01&to=2026-11-30/);
  const watch = page.getByRole("region", { name: "Children to watch" });
  const row = watch.getByRole("row").filter({ hasText: AWAY });
  await expect(row).toContainText("Away 3 days running");
  const link = row.locator('a[data-entity="child"]', { hasText: AWAY });
  await expect(link).toHaveAttribute("href", `/growth/${kids[AWAY]}`);
  await expect(watch.getByRole("row").filter({ hasText: STEADY })).toHaveCount(0);
});

test("3. a child's row counts marked days only; a day nobody marked is counted apart", async ({ page }) => {
  await page.goto(`/attendance?tab=children&class=${encodeURIComponent(CLASS)}&${span}`);
  const table = page.getByRole("region", { name: "Children" });
  const away = table.getByRole("row").filter({ hasText: AWAY });
  // 1 present, 3 absent of 4 marked days = 25%; Friday is unmarked.
  await expect(away).toContainText("25%");
  await expect(away.getByRole("cell", { name: "1 unmarked" })).toHaveCount(1);
  await expect(table.getByRole("row").filter({ hasText: STEADY })).toContainText("100%");
});

test("4. loading the school's report shows a dry run first and writes nothing until Load", async ({ page }) => {
  const [{ n: before }] = await sql<{ n: number }[]>`select count(*)::int as n from attendance`;
  await page.goto("/attendance?tab=overview");
  await page.getByRole("button", { name: "Load attendance report" }).click();
  await page.getByLabel("The school's attendance export (.xlsx)").setInputFiles(path.join(__dirname, "fixtures", "attendance-export.xlsx"));
  await page.getByRole("button", { name: "Check the file" }).click();
  const dry = page.getByRole("region", { name: "What this file would load" });
  await expect(dry).toContainText("3 rows");
  await expect(dry).toContainText("Row 1");
  await expect(dry).toContainText("no child of that name");
  await expect(dry).not.toContainText("Nobody");
  const [{ n: after }] = await sql<{ n: number }[]>`select count(*)::int as n from attendance`;
  expect(after).toBe(before);
  await expect(dry.getByRole("button", { name: /^Load \d+ rows?$/ })).toBeVisible();
});

test("5. an educator sees only their own classes on the overview @core", async ({ browser }) => {
  const context = await signedInAs(browser, "educator", { width: 1280, height: 900 });
  const page = await context.newPage();
  await page.goto(`/attendance?tab=overview&${span}`);
  const classes = page.getByRole("region", { name: "Classes" });
  await expect(classes.getByRole("row").filter({ hasText: CLASS })).toHaveCount(1);
  await expect(classes.getByRole("row").filter({ hasText: OTHER })).toHaveCount(0);
  for (const name of rows.otherNames.slice(0, 3)) await expect(page.getByText(name)).toHaveCount(0);
  await context.close();
});

test("6. Load after the check loads the checked file and says how many rows went in", async ({ page }) => {
  const third = kids[NAMES[2]];
  const [old] = await sql<{ first_name: string; last_name: string | null }[]>`select first_name, last_name from pii.child where child_id = ${third}`;
  await sql`update pii.child set first_name = 'Nobody', last_name = 'Nochild' where child_id = ${third}`;
  try {
    await page.goto("/attendance?tab=overview");
    await page.getByRole("button", { name: "Load attendance report" }).click();
    await page.getByLabel("The school's attendance export (.xlsx)").setInputFiles(path.join(__dirname, "fixtures", "attendance-export.xlsx"));
    await page.getByRole("button", { name: "Check the file" }).click();
    const dry = page.getByRole("region", { name: "What this file would load" });
    await dry.getByRole("button", { name: "Load 3 rows" }).click();
    await expect(dry).toContainText("Loaded 3 rows for 1 child");
    await expect(page.getByText("Choose the school's attendance export (.xlsx) first.")).toHaveCount(0);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from attendance where child_id = ${third}`;
    expect(n).toBe(3);
  } finally {
    await sql`update pii.child set first_name = ${old.first_name}, last_name = ${old.last_name} where child_id = ${third}`;
  }
});

test("7. a day with no register taken shows the gate file's counts beside the register, and no one as away and not told", async ({ page }) => {
  // 4 Nov: STEADY present and AWAY absent in the file (beforeAll), no register mark
  await page.goto(`/attendance?on=${WEEK[2]}`);
  const classes = page.getByRole("region", { name: "Classes" });
  await expect(classes.getByRole("columnheader", { name: "In at the gate" })).toBeVisible();
  await expect(classes.getByRole("columnheader", { name: "Absent on the gate report" })).toBeVisible();
  const row = classes.getByRole("row").filter({ hasText: CLASS });
  const cells = (label: string) => row.locator(`[data-label="${label}"]`);
  await expect(cells("In at the gate")).toHaveText("1");
  await expect(cells("Absent on the gate report")).toHaveText("1");
  await expect(page.getByText("came in at the gate (gate report)")).toBeVisible();
  const silent = page.getByRole("region", { name: "Away, and no parent has told us" });
  await expect(silent).not.toContainText(AWAY);
});
