/**
 * U263 — Today follows the teaching day (ADR 0263). Checks, never layout:
 *   1 an educator on a phone sees the lesson running now with its period number (P-n), Plan opens it in place, Record goes to its page
 *   2 Due today asks her to take her class's attendance; My class says it is not taken yet
 *   3 "Note about a child" saves an observation in the database for the child she picks (the ADR 0240 door), and My class then lists
 *     that child with one note to support
 *   4 a coordinator sees the four school figures, each with its noun, and a job of theirs due today under My jobs, opening its page
 *   5 someone whose only waiting jobs are parent questions is told where they are: never a count above an empty box
 * Its own class (section U263, grade G4), one period that runs all day so "now" holds whenever the test runs. Made-up names only.
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { FAKE_CHILDREN, FAKE_STAFF } from "./fake-names";
import { sessionFor } from "./inventory-fixtures";
import { aClass, aPerson, aSetting, personAsStored } from "./rows";
import { timetableSwitch } from "./educator-screens";
import { TEST_STAFF } from "./global-setup";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "U263";
const TAG = `U263${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
const EDUCATOR = { email: "u263-educator@cornerstone.test", name: FAKE_STAFF[3], role: "educator", classes: [], subjects: [] };
const KIDS = FAKE_CHILDREN.slice(6, 9) as unknown as string[];
let kids: Record<string, string> = {};
let klass = "";
let lesson = "";
let period = "";
let wasTimetable = false;
let restoreWork: (() => Promise<void>) | null = null;

const as = async (browser: Browser, email: string, width = 390) => {
  const context = await browser.newContext({ baseURL: "http://localhost:3100", viewport: { width, height: 844 } });
  await context.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return context.newPage();
};

test.beforeAll(async () => {
  kids = await aClass(sql, SECTION, "G4", KIDS);
  const [c] = await sql<{ klass: string; tenant: string; campus: string; year: string }[]>`
    select id::text as klass, tenant_id::text as tenant, campus_id::text as campus, academic_year_id::text as year from school_class where label = ${SECTION} order by created_at desc limit 1`;
  klass = c.klass;
  if (!(await personAsStored(sql, EDUCATOR.email))) await aPerson(sql, EDUCATOR);
  await sql`insert into staff_role_grant (tenant_id, staff_id, role_code, school_class_id, subject_code, valid_from, granted_by)
    select ${c.tenant}, ps.staff_id, 'class_teacher', ${klass}, null, internal.school_day(${c.tenant}::uuid, now()) - 1, 'u263 test' from pii.staff ps
    where ps.email = ${EDUCATOR.email} and not exists (select 1 from staff_role_grant g where g.staff_id = ps.staff_id and g.school_class_id = ${klass})`;
  const [{ today }] = await sql<{ today: string }[]>`select internal.school_day(${c.tenant}, now())::text as today`;
  await sql`insert into fortnight (tenant_id, academic_year_id, number, kind, starts_on, ends_on, state) values (${c.tenant}, ${c.year}, 263, 'teaching', ${today}::date, ${today}::date + 13, 'frozen')
    on conflict (tenant_id, academic_year_id, starts_on) do update set kind = 'teaching', state = 'frozen'`;
  const [{ id: day }] = await sql<{ id: string }[]>`insert into school_day (tenant_id, campus_id, on_date, kind) values (${c.tenant}, ${c.campus}, ${today}::date, 'teaching')
    on conflict (tenant_id, campus_id, on_date) do update set kind = 'teaching' returning id`;
  const [p] = await sql<{ id: string }[]>`insert into period (tenant_id, grade_code, ord, starts_at, ends_at, label, fixed) values (${c.tenant}, 'G4', 9263, '00:00'::time, '23:59'::time, 'U263 all day', false)
    on conflict (tenant_id, grade_code, starts_at, valid_from) do update set label = excluded.label, ends_at = excluded.ends_at, fixed = false returning id`;
  const [s] = await sql<{ id: string }[]>`insert into session (tenant_id, school_class_id, school_day_id, period_id, subject_code, kind, state, planned, text)
    values (${c.tenant}, ${klass}, ${day}, ${p.id}, 'NUM', 'subject', 'planned', true, 'U263 lesson')
    on conflict (school_class_id, school_day_id, period_id) do update set text = excluded.text returning id::text`;
  lesson = s.id;
  period = p.id;
  const [r] = await sql<{ on: boolean }[]>`select coalesce((select value = 'true'::jsonb from config where key = 'educator.timetable_enabled'), false) as on`;
  wasTimetable = r.on;
  await timetableSwitch(sql, true);
  // a job due today for the coordinator
  const [{ me, tenant }] = await sql<{ me: string; tenant: string }[]>`select ps.staff_id::text as me, s.tenant_id::text as tenant from pii.staff ps join staff s on s.id = ps.staff_id where ps.email = ${TEST_STAFF.email}`;
  await sql`insert into task (tenant_id, title, owner_id, asked_by, due_on, state) values (${tenant}, ${`${TAG} Send the class list`}, ${me}, ${me}, ${today}::date, 'todo')`;
  restoreWork = await aSetting(sql, "work.on", { roles: ["owner", "founder", "coordinator", "head", "educator"] });
});
test.afterAll(async () => {
  await timetableSwitch(sql, wasTimetable);
  await restoreWork?.();
  await sql`delete from task where title like ${`${TAG}%`}`;
  // the lesson and its all-day period leave with the run, so no other spec sees a G4 lesson running all day
  await sql`delete from session where id = ${lesson}`.catch(() => undefined);
  await sql`delete from period where id = ${period} and not exists (select from session s where s.period_id = ${period})`.catch(() => undefined);
  await sql.end();
});

test("1. the lesson running now shows with its period number; Plan opens it in place and Record goes to its page", async ({ browser }) => {
  const page = await as(browser, EDUCATOR.email);
  await page.goto("/my-day");
  const now = page.locator(`[data-now-lesson="${lesson}"]`);
  await expect(now).toContainText(/Now · P\d+/);
  await expect(now.locator("[data-now-record]")).toHaveAttribute("href", `/period/${lesson}`);
  await now.locator("[data-now-plan]").click();
  await expect(page).toHaveURL(new RegExp(`open=lesson(%3A|:)${lesson}`));
  await expect(page.locator(`[data-my-lessons] [data-lesson="${lesson}"] [data-period-n]`)).toHaveText(/^P\d+$/);
});

test("2. Due now asks her to take her class's attendance, and My class says it is not taken", async ({ browser }) => {
  const page = await as(browser, EDUCATOR.email);
  await page.goto("/my-day");
  await expect(page.locator(`[data-today-due] [data-take-register="${klass}"]`)).toHaveAttribute("href", `/attendance?class=${klass}`);
  await expect(page.locator(`[data-today-class] [data-class-away="${klass}"]`)).toContainText("Attendance not taken");
});

test("3. a note about a child is saved for the child she picks, and My class then lists the child to support", async ({ browser }) => {
  const page = await as(browser, EDUCATOR.email);
  await page.goto("/my-day");
  await page.locator("[data-note-open]").click();
  const dialog = page.getByRole("dialog", { name: "What you saw a child do" });
  await expect(dialog.locator("[data-note-photo]")).toContainText("Photos cannot be added yet");
  await dialog.locator("[data-note-child]").selectOption({ label: KIDS[1] });
  await dialog.locator("[data-obs-area]").selectOption({ index: 1 });
  await dialog.locator('[data-obs-signal="amber"]').check();
  await dialog.locator("[data-obs-words]").fill(`${TAG} counted on fingers to add 7 and 5`);
  await dialog.getByRole("button", { name: "Save note" }).click();
  await expect(page.locator("[data-note-saved]")).toContainText("Saved");
  const rows = await sql<{ signal: string; source: string; email: string }[]>`
    select o.signal, o.source, ps.email from pii.observation o join pii.staff ps on ps.staff_id = o.observed_by where o.child_id = ${kids[KIDS[1]]} and o.words like ${`${TAG}%`}`;
  expect(rows).toEqual([{ signal: "amber", source: "typed", email: EDUCATOR.email }]);
  // a note is never deleted (ADR 0240), so an earlier run's notes on this child count too: the line says how many there are now
  const [{ n }] = await sql<{ n: number }[]>`
    select count(*)::int as n from pii.observation o where o.child_id = ${kids[KIDS[1]]} and o.signal = 'amber' and not o.withdrawn
      and not exists (select from pii.observation x where x.supersedes = o.id) and o.observed_on >= internal.school_day(o.tenant_id, now()) - 42`;
  await page.reload();
  await expect(page.locator(`[data-today-class] [data-support="${kids[KIDS[1]]}"]`)).toContainText(`${n} ${n === 1 ? "note" : "notes"} to support`);
});

test("4. a coordinator sees the school figures that ask for something, each with its noun, and a job due today under My jobs opening its page", async ({ browser }) => {
  const page = await as(browser, TEST_STAFF.email, 1440);
  await page.goto("/my-day");
  const figures = page.locator("[data-school-figures] [data-stat]");
  // only a figure that asks for something shows (ADR 0279): never a nought, never a dash
  await expect(page.locator("[data-today]")).toBeVisible();
  for (const said of await figures.allInnerTexts()) {
    expect(said).toMatch(/children in today|parent questions? late|notes? left unconfirmed|lessons? not done last week/i);
    expect(said).toMatch(/[1-9]/);
    expect(said).not.toContain("—");
  }
  const job = page.locator("[data-today-jobs] [data-job]").filter({ hasText: `${TAG} Send the class list` });
  await expect(job).toContainText("Today");
  await expect(job.locator("a").first()).toHaveAttribute("href", /^\/work\/tasks\/[0-9a-f-]{36}$/);
});

test("5. My jobs counts the jobs that are not tasks, each kind a line that opens its list, beside Due now", async ({ browser }) => {
  const [t] = await sql<{ id: string }[]>`insert into ticket (tenant_id, source, conversation, class_label, type_code, level, opened_at, reply_due)
    select c.tenant_id, 'whatsapp', ${263000000 + Math.floor(Math.random() * 1e6)}, internal.class_label(c.grade_code, c.section), 'belongings', 2, now() - interval '1 hour', now() + interval '1 day' from school_class c where c.id = ${klass} returning id::text`;
  try {
    const page = await as(browser, EDUCATOR.email);
    await page.goto("/my-day");
    const box = page.locator("[data-today-jobs]");
    await expect(box.locator('[data-jobs-kind="ticket"]')).toContainText(/\d+ parent questions?/);
    await expect(page.locator("[data-today-due]")).toBeVisible();
    await box.locator('[data-jobs-kind="ticket"] a').first().click();
    await expect(page).toHaveURL(/show=onme.*type=parents/);
  } finally {
    await sql`delete from ticket where id = ${t.id}`;
  }
});
