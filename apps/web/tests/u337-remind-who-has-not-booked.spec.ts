/**
 * U337 — a notice to only the families who have not yet confirmed a month's daycare or clubs (Nimish, 1 Jan 2027). Never layout.
 * A child whose daycare waits for the parent, and one with only a club waiting, are counted; once the parent books or joins, their family is not,
 * while "On <month>'s list" still counts a booked one. What is picked is kept on the draft, and the list says who it is for.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aCare, forgetCare, monthName, officeBooks, ym, type CareRows } from "./care-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U337${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: CareRows;
let club = "";

/** Whether the made-up family is among those a notice for this audience reaches. */
const reached = async (waits: boolean, month = ym(d.nextMonth)) =>
  (await sql`select from internal.message_audience(${d.tenant}, ${sql.json({ care: month, care_waits: waits })}) where family_id = ${d.family}`).length > 0;

test.beforeAll(async () => {
  d = await aCare(sql, TAG);
  const [{ id }] = await sql<{ id: string }[]>`
    insert into care_booking (tenant_id, child_id, campus_id, month, version, status, by_office, recorded_by)
    values (${d.tenant}, ${d.riya}, ${d.neev}, ${d.nextMonth}, 1, 'proposed', true, 'a browser test') returning id`;
  await sql`
    insert into care_booking_slot (tenant_id, booking_id, weekday, starts_at, ends_at, from_on, to_on)
    select ${d.tenant}, ${id}, 1, '15:00', '17:00', ${d.nextMonth}::date, (${d.nextMonth}::date + interval '1 month - 1 day')::date`;
});
test.afterAll(async () => {
  if (club) await sql`update club set active = false where id = ${club}`;
  await forgetCare(sql, d);
  await sql.end();
});

test("1. the writer picks them, and the draft says who it is for", async ({ page }) => {
  const name = monthName(d.nextMonth);
  // as the daycare list's button opens it: the month's families still to book are already picked, by email
  await page.goto(`/notices?care=${ym(d.nextMonth)}`);
  await page.getByLabel("Title").fill(`Remind ${TAG}`);
  await page.getByLabel("Words", { exact: true }).fill("Hello {parent}, your link: {link}");
  await expect(page.locator("label").filter({ hasText: `${name} not booked yet` }).locator("input")).toBeChecked();
  const [{ n }] = await sql<{ n: number }[]>`
    select count(distinct family_id)::int as n from internal.message_audience(${d.tenant}, ${sql.json({ care: ym(d.nextMonth), care_waits: true })})`;
  await expect(page.locator("[data-reach]")).toContainText(`${n}families`);
  await page.getByRole("button", { name: "Save, then test" }).click();
  await expect(page).toHaveURL(/draft=/);
  await expect(page.getByRole("row", { name: new RegExp(`Remind ${TAG}`) })).toContainText(`${name} not booked yet`);
  const [m] = await sql<{ audience: object }[]>`select audience from parent_message where title = ${`Remind ${TAG}`}`;
  expect(m.audience).toMatchObject({ care: ym(d.nextMonth), care_waits: true });
});

test("2. a family is reached only while something waits", async () => {
  expect([await reached(true), await reached(false)]).toEqual([true, true]);
  await officeBooks(sql, d, d.riya, d.neev, d.nextMonth, [{ weekday: 1, starts_at: "15:00", ends_at: "17:00" }]);
  expect([await reached(true), await reached(false)]).toEqual([false, true]);
  // a club the child had last month, not joined again yet
  [{ id: club }] = await sql<{ id: string }[]>`
    insert into club (tenant_id, campus_id, name, monthly_fee, min_age_months) values (${d.tenant}, ${d.neev}, ${`Chess ${TAG}`}, 1500, 0) returning id`;
  await sql`
    insert into club_place (tenant_id, club_id, child_id, from_month, to_month, joined_by, stopped_by)
    values (${d.tenant}, ${club}, ${d.riya}, ${d.nextMonth}, (${d.nextMonth}::date - interval '1 month')::date, 'a browser test', 'a browser test')`;
  expect(await reached(true)).toBe(true);
  await sql`select club_place_set(${d.tenant}, ${d.riya}, ${club}, ${d.nextMonth}::date, true, 'a browser test', true)`;
  expect(await reached(true)).toBe(false);
  expect(await reached(true, "")).toBe(false); // no month: nobody, never everybody
});
