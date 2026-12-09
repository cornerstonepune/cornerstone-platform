/**
 * U166, hidden — the parent home's daycare cards keep to one family and read no birthday (ticket #1162; ADR 0145 item 3,
 * ADR 0159 items 3, 6):
 *   a with two families holding daycare, a parent's home never shows the other family's child, campus line or money; and
 *     the door gives that parent's own children only, with the same paid state as the booking page's door
 *   b opening the home logs no birthday read (it uses pii.parent_care_status, never pii.parent_care)
 * Made-up rows only (tests/care-rows.ts).
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aCare, forgetCare, officeBooks, type CareRows } from "../care-rows";
import { aFamily, type FamilyRows } from "../family-rows";
import { parentSignedIn } from "../parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U166H${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: CareRows;
let y: FamilyRows;

const weekOf = (starts_at: string, ends_at: string) => [1, 2, 3, 4, 5].map((weekday) => ({ weekday, starts_at, ends_at }));

test.beforeAll(async () => {
  d = await aCare(sql, TAG);
  // a third family with daycare of its own: its daughter 9:00 to 17:45, 8.75 hours a day, a figure the first family's
  // home must never show (d.other stays without money, so forgetCare can take it away)
  y = await aFamily(sql, `Y${TAG}`);
  await sql`update pii.child set birthday = (${d.nextMonth}::date - interval '5 years')::date where child_id = ${y.riya}`;
  await officeBooks(sql, d, d.riya, d.neev, d.thisMonth, weekOf("13:30", "17:30"));
  await officeBooks(sql, d, y.riya, d.gurukul, d.thisMonth, weekOf("09:00", "17:45"));
});
test.afterAll(async () => {
  // y holds money now (never deleted): its children leave and its numbers go; the family row stays
  await sql`delete from pii.family_exception where family_id = ${y.family}`;
  await sql`delete from year_programme where child_id in ${sql([y.riya, y.arjun])}`;
  await sql`update child set active = false where id in ${sql([y.riya, y.arjun])}`;
  await sql`update pii.parent set phone = null where parent_id in (select id from parent where family_id = ${y.family})`;
  await forgetCare(sql, d);
  await sql.end();
});

test("a. a parent's home shows their own children's daycare only, and the door keeps to the family", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent");
  await expect(page.getByRole("region", { name: `Riya${TAG} Testfamily` }).locator('[data-service="daycare"]').first()).toBeVisible();
  const html = await page.content();
  for (const never of [`RiyaY${TAG}`, `ArjunY${TAG}`, `RiyaX${TAG}`, y.riya, y.arjun, "8.75"]) expect(html).not.toContain(never);
  await context.close();

  const rows = await sql<{ child_id: string; paid: string | null }[]>`
    select child_id, paid from pii.parent_care_status(${d.mother}, ${d.thisMonth}::date)`;
  expect(rows.map((r) => r.child_id).sort()).toEqual([d.riya, d.arjun].sort());
  const before = await sql<{ child_id: string; paid: string | null }[]>`
    select child_id, paid from pii.parent_care(${d.mother}, ${d.thisMonth}::date)`;
  expect(rows.map((r) => [r.child_id, r.paid]).sort()).toEqual(before.map((r) => [r.child_id, r.paid]).sort());
  const theirs = await sql<{ id: string }[]>`
    select p.id from parent p join pii.parent pp on pp.parent_id = p.id where p.family_id = ${y.family} and pp.first_name = ${`PriyaY${TAG}`}`;
  const seen = await sql<{ child_id: string }[]>`select child_id from pii.parent_care_status(${theirs[0].id}, ${d.thisMonth}::date)`;
  expect(seen.map((r) => r.child_id).sort()).toEqual([y.riya, y.arjun].sort());
});

test("b. opening the home logs no birthday read", async ({ browser }) => {
  const [{ at }] = await sql<{ at: string }[]>`select now()::text as at`;
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent");
  await expect(page.getByRole("region", { name: "Your children" })).toContainText(`Riya${TAG}`);
  await context.close();
  const logged = await sql`
    select 1 from access_log where child_id in ${sql([d.riya, d.arjun])} and action = 'read_birthday' and occurred_at >= ${at}::timestamptz`;
  expect(logged).toHaveLength(0);
});
