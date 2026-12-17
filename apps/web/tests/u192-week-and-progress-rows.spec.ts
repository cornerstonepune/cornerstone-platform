/**
 * U192 rows — the Timetable and Progress tabs on a real lesson and a real register mark (ADR 0192, #1280). Never layout.
 *   1 Timetable shows the lessons of the shown day with their words and the school's subject colour, and a day chip moves to another day
 *   2 the tabs keep the chosen child; another family's child in the address is never shown
 *   3 Progress counts this month's days in from the newest register mark, says it in words and shows the year's share
 *   4 Home says what is on tomorrow and this month's days in
 *   5 Progress shows an assessment note once an educator signed it and the child's consent is on record (ADR 0196); a draft never shows
 * The lessons are the run's own (periods at night times no school uses), in a class made for the run; the switch `educator.timetable_enabled` is
 * put back as it was. Marks are never deleted (the table is append-only); the child leaves the school when the run ends.
 */
import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { addDays, isoDay, schoolWeekOf } from "../lib/parent-week";
import { aDesk, forgetDesk, parentSignedIn, type DeskRows } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U1R${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); // the seed's school.time_zone
const monday = schoolWeekOf(today);
let d: DeskRows;
let was: { tenant_id: string; value: unknown }[];
let tomorrow: string;

/** What the run made or changed, to put back: the sessions and periods it added, and the kind of a school day that was there already. */
const made = { sessions: [] as string[], periods: [] as string[], days: [] as { id: string; kind: string }[], newDays: [] as string[] };

/** A lesson of the class on `day`, in its own period (a night time, so no real period of the school is touched). */
async function aLesson(klass: string, day: string, starts: string, label: string, subject: string | null, kind: string) {
  const [{ t, campus, grade }] = await sql<{ t: string; campus: string; grade: string }[]>`select tenant_id as t, campus_id as campus, grade_code as grade from school_class where id = ${klass}`;
  let [sd] = await sql<{ id: string; kind: string }[]>`select id, kind from school_day where tenant_id = ${t} and campus_id = ${campus} and on_date = ${day}::date`;
  if (!sd) {
    [sd] = await sql<{ id: string; kind: string }[]>`insert into school_day (tenant_id, campus_id, on_date, kind) values (${t}, ${campus}, ${day}::date, 'teaching') returning id, kind`;
    made.newDays.push(sd.id);
  } else if (sd.kind !== "teaching" && !made.days.some((x) => x.id === sd.id)) {
    made.days.push(sd);
    await sql`update school_day set kind = 'teaching' where id = ${sd.id}`;
  }
  let [per] = await sql<{ id: string }[]>`select id from period where tenant_id = ${t} and grade_code = ${grade} and starts_at = ${starts}::time`;
  if (!per) {
    [per] = await sql<{ id: string }[]>`
      insert into period (tenant_id, grade_code, ord, starts_at, ends_at, label, fixed) values (${t}, ${grade}, 95, ${starts}::time, ${starts}::time + interval '20 minutes', ${label}, ${kind === "fixed"}) returning id`;
    made.periods.push(per.id);
  }
  const [s] = await sql<{ id: string }[]>`
    insert into session (tenant_id, school_class_id, school_day_id, period_id, subject_code, kind, text)
    values (${t}, ${klass}, ${sd.id}, ${per.id}, ${subject}, ${kind}, '') on conflict (school_class_id, school_day_id, period_id) do nothing returning id`;
  if (s) made.sessions.push(s.id);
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
  if (made.sessions.length) await sql`delete from session where id in ${sql(made.sessions)}`;
  if (made.periods.length) await sql`delete from period where id in ${sql(made.periods)}`;
  for (const x of made.days) await sql`update school_day set kind = ${x.kind} where id = ${x.id}`;
  if (made.newDays.length) await sql`delete from school_day where id in ${sql(made.newDays)} and not exists (select 1 from session where school_day_id = school_day.id)`;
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
  await expect(card).not.toContainText("This year"); // every mark is in this month: the year would only repeat it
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

test("5. Progress shows a signed assessment note with consent on record, never a draft", async ({ browser }) => {
  const [{ t, first }] = await sql<{ t: string; first: string }[]>`select c.tenant_id as t, p.first_name as first from child c join pii.child p on p.child_id = c.id where c.id = ${d.arjun}`;
  const key = `assessment~${TAG}~${monday}~u192`;
  const note = async (words: string) => {
    const body = JSON.stringify({ facts: {}, draft: { where_now: [words], effort_next: ["The next step is exchanging a ten first."], at_home: [] } });
    const [n] = await sql<{ id: string }[]>`insert into parent_note (tenant_id, child_id, week, body, assessment_key, created_at)
      values (${t}, ${d.arjun}, ${monday}::date, ${body}, ${key}, clock_timestamp()) returning id`;
    return { id: n.id, sha: createHash("sha256").update(body).digest("hex") };
  };
  const signed = await note("[child] is comfortable adding two-digit numbers.");
  await sql`update parent_note set approved_by = 'u192 rows', approved_sha = ${signed.sha} where id = ${signed.id}`;
  await note("[child] draft words that no educator signed.");
  if (!(await sql`select 1 from data_register where tenant_id = ${t} limit 1`).length)
    await sql`insert into data_register (tenant_id, code, ord, what, why, how_long, who_sees, tables) values (${t}, 'u192', 1, 'a note', 'to tell parents', 'a year', 'the parent', ${["parent_note"]})`;
  await sql`insert into consent (tenant_id, child_id, decision, given_by, how, recorded_by) values (${t}, ${d.arjun}, 'given', 'mother', 'a signed form', 'u192 rows')`;
  const ctx = await parentSignedIn(browser, d.mother, d.phone);
  const page = await ctx.newPage();
  await page.goto(`/parent/progress?child=${d.arjun}`);
  const card = page.getByRole("region", { name: "Learning" });
  await expect(card).toContainText("Class assessment");
  await expect(card).toContainText(`${first} is comfortable adding two-digit numbers.`);
  await expect(card).toContainText("Where the effort goes next");
  await expect(card).not.toContainText("draft words");
  await expect(card).not.toContainText("[child]");
  await ctx.close();
});
