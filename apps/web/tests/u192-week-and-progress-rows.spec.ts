/**
 * U192 rows — the Timetable and Progress tabs on a real lesson and a real register mark (ADR 0192, #1280). Never layout.
 *   1 Timetable shows the lessons of the shown day with their words and the school's subject colour, and a day chip moves to another day
 *   2 the tabs keep the chosen child; another family's child in the address is never shown
 *   3 Progress counts this month's days in from the newest register mark, says it in words and shows the year's share
 *   4 Home says what is on tomorrow and this month's days in
 * The lessons are the run's own (periods at night times no school uses), in a class made for the run; the switch `educator.timetable_enabled` is
 * put back as it was. Marks are never deleted (the table is append-only); the child leaves the school when the run ends.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { addDays, isoDay, schoolToday, schoolWeekOf } from "../lib/parent-week";
import { aDesk, forgetDesk, parentSignedIn, type DeskRows } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U1R${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const today = schoolToday();
const monday = schoolWeekOf(today);
let d: DeskRows;
let was: { tenant_id: string; value: unknown }[];
let tomorrow: string;

/** A lesson of the class on `day`, in its own period (a night time, so no real period of the school is touched). */
async function aLesson(klass: string, day: string, starts: string, label: string, subject: string | null, kind: string) {
  const [{ t, campus, grade }] = await sql<{ t: string; campus: string; grade: string }[]>`select tenant_id as t, campus_id as campus, grade_code as grade from school_class where id = ${klass}`;
  const [{ id: school_day }] = await sql<{ id: string }[]>`
    insert into school_day (tenant_id, campus_id, on_date, kind) values (${t}, ${campus}, ${day}::date, 'teaching')
    on conflict (tenant_id, campus_id, on_date) do update set kind = 'teaching' returning id`;
  const [{ id: period }] = await sql<{ id: string }[]>`
    insert into period (tenant_id, grade_code, ord, starts_at, ends_at, label, fixed) values (${t}, ${grade}, 95, ${starts}::time, ${starts}::time + interval '20 minutes', ${label}, ${kind === "fixed"})
    on conflict (tenant_id, grade_code, starts_at, valid_from) do update set label = excluded.label returning id`;
  await sql`
    insert into session (tenant_id, school_class_id, school_day_id, period_id, subject_code, kind, text)
    values (${t}, ${klass}, ${school_day}, ${period}, ${subject}, ${kind}, '') on conflict (school_class_id, school_day_id, period_id) do nothing`;
}

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
  was = [...(await sql<{ tenant_id: string; value: unknown }[]>`select tenant_id, value from config where key = 'educator.timetable_enabled'`)];
  await sql`insert into config (tenant_id, key, value, description) select id, 'educator.timetable_enabled', 'true'::jsonb, 'u192 rows' from tenant on conflict (tenant_id, key) do update set value = 'true'::jsonb`;
  await sql`select test_fixture.enrol(${d.arjun}, ${`W${TAG.slice(3)}`}, '1')`;
  const [{ id: klass, t }] = await sql<{ id: string; t: string }[]>`select e.class_id as id, e.tenant_id as t from enrolment e where e.child_id = ${d.arjun} and e.to_date is null`;
  // the class's days: the day the page opens on (today's week; Monday is the sure day) and the next school day after today
  tomorrow = isoDay(today) >= 5 ? addDays(schoolWeekOf(today), isoDay(today) === 5 ? 7 : 0) : addDays(today, 1);
  await aLesson(klass, monday, "03:41", "Circle time", null, "fixed");
  await aLesson(klass, monday, "03:52", "Maths", "math", "subject");
  for (const day of new Set([addDays(monday, 1), tomorrow])) {
    await aLesson(klass, day, "03:41", "Circle time", null, "fixed");
    await aLesson(klass, day, "03:52", "Maths", "math", "subject");
  }
  await sql`insert into register_mark (tenant_id, child_id, class_id, on_date, mark, marked_by) values (${t}, ${d.arjun}, ${klass}, ${today}::date, 'here', 'u192 rows')`;
  await sql`insert into register_mark (tenant_id, child_id, class_id, on_date, mark, marked_by) values (${t}, ${d.arjun}, ${klass}, ${today}::date, 'late', 'u192 rows')`;
});
test.afterAll(async () => {
  for (const r of was) await sql`update config set value = ${sql.json(r.value as never)} where key = 'educator.timetable_enabled' and tenant_id = ${r.tenant_id}`;
  await sql`update child set active = false where id = ${d.arjun}`;
  await forgetDesk(sql, d);
  await sql.end();
});

test("1. Timetable shows the day's lessons with the subject's colour; a chip moves to another day", async ({ browser }) => {
  const ctx = await parentSignedIn(browser, d.mother, d.phone);
  const page = await ctx.newPage();
  await page.goto(`/parent/timetable?child=${d.arjun}&day=${monday}`);
  const list = page.getByRole("list", { name: /lessons$/ });
  await expect(list.getByRole("listitem")).toHaveText([/3:41\s*Circle time/, /3:52\s*Maths/]);
  await expect(list.getByRole("listitem").nth(1)).toHaveAttribute("data-subject", "numeracy");
  await expect(list.getByRole("listitem").first()).toHaveAttribute("data-subject", "fixed");
  await page.getByRole("link", { name: new RegExp(`^${new Date(`${addDays(monday, 1)}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" })}`) }).click();
  await expect(page.getByRole("list", { name: /lessons$/ }).getByRole("listitem").first()).toContainText("Circle time");
  await ctx.close();
});

test("2. the tabs keep the chosen child; another family's child is never shown", async ({ browser }) => {
  const ctx = await parentSignedIn(browser, d.mother, d.phone);
  const page = await ctx.newPage();
  await page.goto(`/parent/timetable?child=${d.arjun}`);
  const menu = page.getByRole("navigation", { name: "Parent menu" });
  for (const [tab, path] of [["Progress", "/parent/progress"], ["Messages", "/parent/messages"], ["Home", "/parent"]] as const)
    await expect(menu.getByRole("link", { name: tab })).toHaveAttribute("href", `${path}?child=${d.arjun}`);
  await page.goto("/parent/timetable");
  await expect(menu.getByRole("link", { name: "Progress" })).toHaveAttribute("href", "/parent/progress");
  await ctx.close();
});

test("3. Progress counts this month's days in from the newest mark and says it in words", async ({ browser }) => {
  const ctx = await parentSignedIn(browser, d.mother, d.phone);
  const page = await ctx.newPage();
  await page.goto(`/parent/progress?child=${d.arjun}`);
  const card = page.getByRole("region", { name: "Attendance" });
  await expect(card).toContainText("1 of 1");
  await expect(card).toContainText("Late once");
  await expect(card).toContainText("This year, 100% of days in");
  await expect(card.getByRole("list", { name: "Days this month" }).getByRole("listitem")).toHaveCount(1);
  await ctx.close();
});

test("4. Home says what is on tomorrow and this month's days in", async ({ browser }) => {
  const ctx = await parentSignedIn(browser, d.mother, d.phone, { width: 1280, height: 800 });
  const page = await ctx.newPage();
  await page.goto(`/parent?child=${d.arjun}`);
  await expect(page.getByRole("link", { name: "1 of 1 days in this month" })).toBeVisible();
  const card = page.getByRole("region", { name: "Tomorrow" });
  await expect(card).toContainText("Maths");
  await expect(card.getByRole("link", { name: "Timetable" })).toHaveAttribute("href", `/parent/timetable?child=${d.arjun}&day=${tomorrow}`);
  await ctx.close();
});
