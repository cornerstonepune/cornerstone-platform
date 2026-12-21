/**
 * U274 — two feedback loops (ADR 0274; Nimish, 21 Dec 2026). Checks, never layout:
 *   1 the class's educator, on a phone, taps "Didn't work" on today's lesson, writes a few words and saves: the database holds it, naming
 *     the lesson's activity; the page then says she said it
 *   2 the coordinator says it didn't work too: Curriculum › How lessons went lists the plan under "Needs a look", with both answers counted,
 *     and the activity's own page lists the words
 *   3 an event that is over asks for its debrief; a line added under "Change next time" is in the database
 *   4 the same event a year later opens with "Learnings from last time"; Add to plan puts the line on its plan as a task
 *   5 a coordinator by role who neither teaches the class nor sees every member of staff is still asked (the database's door lets them;
 *     on staging the demo coordinator and founder were not shown the card, 21 Dec)
 * Its own class (section U274, grade G4), lesson and events, tagged per run and taken out after. Made-up names only.
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { FAKE_CHILDREN, FAKE_STAFF } from "./fake-names";
import { sessionFor } from "./inventory-fixtures";
import { aClass, aPerson, aSetting, personAsStored } from "./rows";
import { TEST_STAFF } from "./global-setup";
import { timetableSwitch } from "./educator-screens";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "U274";
const TAG = `U274${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
const LEAD = { email: "u274-lead@cornerstone.test", name: FAKE_STAFF[5], role: "coordinator", classes: [], subjects: [] };
const EDUCATOR = { email: "u274-educator@cornerstone.test", name: FAKE_STAFF[4], role: "educator", classes: [], subjects: [] };
let lesson = "";
let period = "";
let activity = { code: "", name: "" };
let past = "";
let next = "";
let restoreWork: (() => Promise<void>) | null = null;
let wasTimetable = false;

const as = async (browser: Browser, email: string, width = 390) => {
  const context = await browser.newContext({ baseURL: "http://localhost:3100", viewport: { width, height: 844 } });
  await context.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return context.newPage();
};

test.beforeAll(async () => {
  await aClass(sql, SECTION, "G4", FAKE_CHILDREN.slice(9, 11) as unknown as string[]);
  const [c] = await sql<{ klass: string; tenant: string; campus: string }[]>`
    select id::text as klass, tenant_id::text as tenant, campus_id::text as campus from school_class where label = ${SECTION} order by created_at desc limit 1`;
  if (!(await personAsStored(sql, EDUCATOR.email))) await aPerson(sql, EDUCATOR);
  if (!(await personAsStored(sql, LEAD.email))) await aPerson(sql, LEAD);
  await sql`insert into staff_role_grant (tenant_id, staff_id, role_code, school_class_id, subject_code, valid_from, granted_by)
    select ${c.tenant}, ps.staff_id, 'class_teacher', ${c.klass}, null, internal.school_day(${c.tenant}::uuid, now()) - 1, 'u274 test' from pii.staff ps
    where ps.email = ${EDUCATOR.email} and not exists (select 1 from staff_role_grant g where g.staff_id = ps.staff_id and g.school_class_id = ${c.klass})`;
  const [{ today }] = await sql<{ today: string }[]>`select internal.school_day(${c.tenant}, now())::text as today`;
  const [{ id: day }] = await sql<{ id: string }[]>`insert into school_day (tenant_id, campus_id, on_date, kind) values (${c.tenant}, ${c.campus}, ${today}::date, 'teaching')
    on conflict (tenant_id, campus_id, on_date) do update set kind = 'teaching' returning id`;
  const [p] = await sql<{ id: string }[]>`insert into period (tenant_id, grade_code, ord, starts_at, ends_at, label, fixed) values (${c.tenant}, 'G4', 9274, '00:01'::time, '23:58'::time, 'U274 all day', false)
    on conflict (tenant_id, grade_code, starts_at, valid_from) do update set label = excluded.label, ends_at = excluded.ends_at, fixed = false returning id`;
  [activity] = await sql<{ code: string; name: string }[]>`select code, name from activity where tenant_id = ${c.tenant} order by code limit 1`;
  const [s] = await sql<{ id: string }[]>`insert into session (tenant_id, school_class_id, school_day_id, period_id, subject_code, kind, state, planned, text, activity_code)
    values (${c.tenant}, ${c.klass}, ${day}, ${p.id}, 'NUM', 'subject', 'planned', true, 'U274 lesson', ${activity.code})
    on conflict (school_class_id, school_day_id, period_id) do update set text = excluded.text, activity_code = excluded.activity_code returning id::text`;
  lesson = s.id;
  period = p.id;
  const [r] = await sql<{ on: boolean }[]>`select coalesce((select value = 'true'::jsonb from config where key = 'educator.timetable_enabled'), false) as on`;
  wasTimetable = r.on;
  await timetableSwitch(sql, true);
  restoreWork = await aSetting(sql, "work.on", { roles: ["owner", "founder", "coordinator", "head"] });
  const [{ me }] = await sql<{ me: string }[]>`select staff_id::text as me from pii.staff where email = ${TEST_STAFF.email}`;
  [{ id: past }] = await sql<{ id: string }[]>`insert into school_event (tenant_id, name, on_date, owner_id, made_by) values (${c.tenant}, ${`${TAG} Sports Day 2026`}, ${today}::date - 10, ${me}, ${me}) returning id::text`;
  [{ id: next }] = await sql<{ id: string }[]>`insert into school_event (tenant_id, name, on_date, owner_id, made_by) values (${c.tenant}, ${`${TAG} Sports Day 2027`}, ${today}::date + 355, ${me}, ${me}) returning id::text`;
});
test.afterAll(async () => {
  await restoreWork?.();
  await timetableSwitch(sql, wasTimetable);
  await sql`delete from lesson_feedback where session_id = ${lesson}::uuid`.catch(() => undefined);
  await sql`delete from session where id = ${lesson}::uuid`.catch(() => undefined);
  await sql`delete from period where id = ${period}::uuid and not exists (select from session s where s.period_id = ${period}::uuid)`.catch(() => undefined);
  await sql`delete from chat_thread where event_id in (select id from school_event where name like ${`${TAG}%`})`;
  await sql`delete from task where event_id in (select id from school_event where name like ${`${TAG}%`})`;
  await sql`delete from school_event where name like ${`${TAG}%`}`;
  await sql.end();
});

const said = () => sql<{ went: string; words: string | null; activity_code: string | null }[]>`select went, words, activity_code from lesson_feedback where session_id = ${lesson}::uuid order by created_at`;

test("1. the educator says on her phone that today's lesson didn't work", async ({ browser }) => {
  const page = await as(browser, EDUCATOR.email);
  await page.goto(`/period/${lesson}`);
  const card = page.getByRole("region", { name: "How did it go?" });
  await card.getByRole("radio", { name: "Didn't work" }).click();
  await card.getByLabel("What happened? (optional)").fill(`${TAG} the coins ran short`);
  await card.getByRole("button", { name: "Save" }).click();
  await expect(card.getByRole("status")).toContainText("Saved.");
  expect(await said()).toEqual([{ went: "not", words: `${TAG} the coins ran short`, activity_code: activity.code }]);
  await page.reload();
  await expect(page.getByRole("region", { name: "How did it go?" })).toContainText("You said it");
  await expect(page.getByRole("region", { name: "How did it go?" }).getByRole("radio", { name: "Didn't work" })).toHaveAttribute("aria-checked", "true");
});

test("2. two 'didn't work' put the plan under Needs a look, and its page lists the words", async ({ page }) => {
  await page.goto(`/period/${lesson}`);
  const card = page.getByRole("region", { name: "How did it go?" });
  await card.getByRole("radio", { name: "Didn't work" }).click();
  await card.getByRole("button", { name: "Save" }).click();
  await expect(card.getByRole("status")).toContainText("Saved.");
  expect((await said()).length).toBe(2);

  await page.goto("/setup/curriculum/feedback?show=look");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("How lessons went");
  const row = page.getByRole("region", { name: "Lesson plans" }).getByRole("row").filter({ hasText: activity.name });
  await expect(row).toContainText("Needs a look");
  await expect(row).toContainText(`${TAG} the coins ran short`);

  await row.getByRole("link", { name: activity.name }).click();
  await expect(page.getByRole("region", { name: "How it went in class" })).toContainText(`${TAG} the coins ran short`);
});

test("3. an event that is over asks for its debrief, and a change is kept", async ({ page }) => {
  await page.goto(`/work/events/${past}`);
  await page.getByRole("link", { name: "Write the debrief" }).click();
  await expect(page).toHaveURL(/tab=learnings/);
  const change = page.locator("[data-learning-kind=change]");
  await change.getByLabel("What should we do differently next time?").fill(`${TAG} Test the sound system the day before`);
  await change.getByRole("button", { name: "Add" }).click();
  await expect(change.getByRole("status")).toContainText("Added.");
  await expect(change).toContainText(`${TAG} Test the sound system the day before`);
  const rows = await sql<{ kind: string }[]>`select kind from event_learning where event_id = ${past}::uuid and removed_at is null`;
  expect(rows.map((r) => r.kind)).toEqual(["change"]);
});

test("4. next year's event opens with last time's learnings; Add to plan makes it a task", async ({ page }) => {
  await page.goto(`/work/events/${next}`);
  const last = page.getByRole("region", { name: "Learnings from last time" });
  await expect(last).toContainText(`${TAG} Sports Day 2026`);
  const line = last.locator("[data-last-learning=change]").filter({ hasText: `${TAG} Test the sound system` });
  await line.getByRole("button", { name: "Add to plan" }).click();
  await expect(page.getByRole("region", { name: "Learnings from last time" }).locator("[data-last-learning=change]").filter({ hasText: `${TAG} Test the sound system` })).toContainText("On the plan");
  const t = await sql<{ title: string }[]>`select title from task where event_id = ${next}::uuid`;
  expect(t.map((x) => x.title)).toEqual([`${TAG} Test the sound system the day before`]);
});

test("5. a coordinator who does not teach the class is asked too, and saves", async ({ browser }) => {
  const page = await as(browser, LEAD.email);
  await page.goto(`/period/${lesson}`);
  const card = page.getByRole("region", { name: "How did it go?" });
  await card.getByRole("radio", { name: "Mixed" }).click();
  await card.getByRole("button", { name: "Save" }).click();
  await expect(card.getByRole("status")).toContainText("Saved.");
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from lesson_feedback f join pii.staff ps on ps.staff_id = f.staff_id
    where f.session_id = ${lesson}::uuid and ps.email = ${LEAD.email}`;
  expect(n).toBe(1);
  await page.context().close();
});
