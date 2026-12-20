/**
 * U239 — My day runs as the teacher's day (ADR 0239). Today's tab shows the steps in order; on the school's Wi-Fi (its address in
 * config `staff.school_networks`) the page asks "You're at school?" and one tap checks in as `wifi`; anywhere else the step's
 * button checks in as `button`. Its own person and class (section U239), lessons on today's date. Names are from fake-names.
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { FAKE_CHILDREN, FAKE_STAFF } from "./fake-names";
import { sessionFor } from "./inventory-fixtures";
import { aClass, aPerson, personAsStored } from "./rows";
import { timetableSwitch } from "./educator-screens";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "U239";
const SCHOOL_IP = "203.0.113.39"; // a documentation address (RFC 5737)
const ON_WIFI = { email: "u239-wifi@cornerstone.test", name: FAKE_STAFF[1], role: "educator", classes: [], subjects: [] };
const ON_DATA = { email: "u239-data@cornerstone.test", name: FAKE_STAFF[2], role: "educator", classes: [], subjects: [] };
let wasTimetable = false;
let hadNetworks: unknown = null;

const as = async (browser: Browser, email: string, ip: string) => {
  const context = await browser.newContext({ baseURL: "http://localhost:3100", viewport: { width: 390, height: 844 }, extraHTTPHeaders: { "x-forwarded-for": ip } });
  await context.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return context.newPage();
};
const checkin = (email: string) => sql<{ how: string }[]>`
  select k.how from staff_checkin k join pii.staff ps on ps.staff_id = k.staff_id
  where ps.email = ${email} and k.on_date = internal.school_day(k.tenant_id, now())`;

test.beforeAll(async () => {
  await aClass(sql, SECTION, "G2", FAKE_CHILDREN.slice(0, 3) as unknown as string[]);
  const [{ klass, tenant, campus, year }] = await sql<{ klass: string; tenant: string; campus: string; year: string }[]>`
    select id as klass, tenant_id as tenant, campus_id as campus, academic_year_id as year from school_class where label = ${SECTION} order by created_at desc limit 1`;
  for (const [p, role, subject] of [[ON_WIFI, "class_teacher", null], [ON_DATA, "subject_educator", "NUM"]] as const) {
    if (!(await personAsStored(sql, p.email))) await aPerson(sql, p);
    await sql`insert into staff_role_grant (tenant_id, staff_id, role_code, school_class_id, subject_code, valid_from, granted_by)
      select ${tenant}, ps.staff_id, ${role}, ${klass}, ${subject}, current_date - 1, 'u239 test' from pii.staff ps
      where ps.email = ${p.email} and not exists (select 1 from staff_role_grant g where g.staff_id = ps.staff_id and g.school_class_id = ${klass})`;
  }
  // a run starts with neither checked in today (an earlier run's tap would keep the dialog away)
  await sql`delete from staff_checkin where staff_id in (select staff_id from pii.staff where email in (${ON_WIFI.email}, ${ON_DATA.email}))`;
  const [{ today }] = await sql<{ today: string }[]>`select internal.school_day(${tenant}, now())::text as today`;
  await sql`insert into fortnight (tenant_id, academic_year_id, number, kind, starts_on, ends_on, state) values (${tenant}, ${year}, 239, 'teaching', ${today}::date, ${today}::date + 13, 'frozen')
    on conflict (tenant_id, academic_year_id, starts_on) do update set kind = 'teaching', state = 'frozen'`;
  const [{ id: day }] = await sql<{ id: string }[]>`insert into school_day (tenant_id, campus_id, on_date, kind) values (${tenant}, ${campus}, ${today}::date, 'teaching')
    on conflict (tenant_id, campus_id, on_date) do update set kind = 'teaching' returning id`;
  const [p] = await sql<{ id: string }[]>`insert into period (tenant_id, grade_code, ord, starts_at, ends_at, label, fixed) values (${tenant}, 'G2', 9239, '23:00'::time, '23:40'::time, 'U239 period', false)
    on conflict (tenant_id, grade_code, starts_at, valid_from) do update set label = excluded.label returning id`;
  await sql`insert into session (tenant_id, school_class_id, school_day_id, period_id, subject_code, kind, state, planned, text)
    values (${tenant}, ${klass}, ${day}, ${p.id}, 'NUM', 'subject', 'planned', true, 'U239 lesson') on conflict (school_class_id, school_day_id, period_id) do nothing`;
  [{ v: hadNetworks }] = await sql<{ v: unknown }[]>`select (select value from config where tenant_id = ${tenant} and key = 'staff.school_networks') as v`;
  await sql`insert into config (tenant_id, key, value) values (${tenant}, 'staff.school_networks', ${sql.json({ ips: [SCHOOL_IP] })})
    on conflict (tenant_id, key) do update set value = excluded.value`;
  const [r] = await sql<{ on: boolean }[]>`select coalesce((select value = 'true'::jsonb from config where key = 'educator.timetable_enabled'), false) as on`;
  wasTimetable = r.on;
  await timetableSwitch(sql, true);
});
test.afterAll(async () => {
  await timetableSwitch(sql, wasTimetable);
  if (hadNetworks === null) await sql`delete from config where key = 'staff.school_networks'`;
  else await sql`update config set value = ${sql.json(hadNetworks as never)} where key = 'staff.school_networks'`;
  await sql.end();
});

test("1. Today shows check in, the lesson in the timeline with its plan and record, and the register to take (ADR 0263: no step strip)", async ({ browser }) => {
  const page = await as(browser, ON_DATA.email, "198.51.100.7");
  await page.goto("/my-day");
  await expect(page.locator("[data-day-flow]")).toHaveCount(0);
  await expect(page.locator("[data-today-due] [data-checkin-press]")).toBeVisible();
  const lesson = page.locator("[data-my-lessons] [data-lesson]");
  await expect(lesson.first()).toBeVisible();
  await expect(lesson.first().locator("[data-lesson-page]")).toHaveAttribute("href", /^\/period\//);
  await expect(page.locator("[data-today-due] [data-take-register]")).toBeVisible();
});

test("2. on the school's Wi-Fi the page asks at once, and one tap checks in as wifi", async ({ browser }) => {
  const page = await as(browser, ON_WIFI.email, SCHOOL_IP);
  await page.goto("/my-day");
  const ask = page.getByRole("dialog", { name: /You're at school\?/ });
  await expect(ask).toBeVisible();
  await ask.locator("[data-checkin-confirm]").click();
  await expect(page.locator("[data-checked-in]")).toContainText("on the school Wi-Fi");
  expect((await checkin(ON_WIFI.email)).map((r) => r.how)).toEqual(["wifi"]);
  await page.reload();
  await expect(page.getByRole("dialog", { name: /You're at school\?/ })).toHaveCount(0);
});

test("3. off the school's Wi-Fi nothing pops up; the button checks in as button", async ({ browser }) => {
  const page = await as(browser, ON_DATA.email, "198.51.100.7");
  await page.goto("/my-day");
  await expect(page.getByRole("dialog", { name: /You're at school\?/ })).toHaveCount(0);
  await page.locator("[data-checkin-press]").click();
  await expect(page.locator("[data-checked-in]")).toBeVisible();
  expect((await checkin(ON_DATA.email)).map((r) => r.how)).toEqual(["button"]);
});

test("4. on a day the school is closed nobody is asked to check in (ADR 0271: not on a Sunday or a holiday)", async ({ browser }) => {
  await sql`delete from staff_checkin where staff_id in (select staff_id from pii.staff where email = ${ON_WIFI.email})`;
  const [{ tenant }] = await sql<{ tenant: string }[]>`select id as tenant from tenant limit 1`;
  const close = (kind: string) => sql`update school_day set kind = ${kind} where tenant_id = ${tenant} and on_date = internal.school_day(${tenant}, now())`;
  await close("holiday");
  try {
    const page = await as(browser, ON_WIFI.email, SCHOOL_IP);
    await page.goto("/my-day");
    await expect(page.locator("[data-today-due]").or(page.locator("main")).first()).toBeVisible();
    await expect(page.getByRole("dialog", { name: /You're at school\?/ })).toHaveCount(0);
    await expect(page.locator("[data-checkin-press]")).toHaveCount(0);
  } finally {
    await close("teaching");
  }
});
