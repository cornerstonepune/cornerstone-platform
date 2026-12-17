/**
 * U166 — SO-care frames 1–3: the parent home shows each child's daycare this month and next (ticket #1162; ADR 0159 items
 * 3, 6). Never layout. Inside "Your children" each child is a region named by the child's first and last name; a child
 * with a band carries a School `ServiceChip` (`data-service="school"`); each month's daycare is one list item with a
 * Daycare `ServiceChip`, the month's name and its state in words (Paid, Checking, Not paid, Not booked). The checks:
 *   1 a family with both: the school child and the daycare child each show; the daycare child's this month reads Paid and
 *     next month Not paid, with a link to /parent/pay and "Change <next month>"; the school child is offered
 *     "Book <next month>"; "<next month> bookings close on" shows while the window is open
 *   2 a daycare-only family (a child with no band): no School tag anywhere; this month's booking and next month
 *     "Not booked", with "Book <next month>"
 *   3 a school-only family: no Daycare tag and no "Not booked"; one quiet line for the family (not per child), "Daycare and
 *     after-school clubs are open for <next month>."
 * Made-up rows only (tests/care-rows.ts, tests/family-rows.ts); the parent's cookie is signed as the site signs it.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aCare, forgetCare, monthName, officeBooks, ym, type CareRows } from "./care-rows";
import { aPayment } from "./fee-rows";
import { aFamily, forgetFamily, type FamilyRows } from "./family-rows";
import { parentSignedIn } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U166${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: CareRows;
let m: FamilyRows | undefined;
let s: FamilyRows | undefined;

const weekOf = (starts_at: string, ends_at: string) => [1, 2, 3, 4, 5].map((weekday) => ({ weekday, starts_at, ends_at }));
const motherOf = async (f: FamilyRows) =>
  (
    await sql<{ id: string }[]>`
      select p.id from parent p join pii.parent pp on pp.parent_id = p.id where p.family_id = ${f.family} and pp.first_name = ${`Priya${f.tag}`}`
  )[0].id;
/** A family that now holds daycare money: its charges stay (money is never deleted), so the family row stays too; its
 *  children leave the school and its numbers are taken away, as forgetFamily does for the rest. */
async function leave(f: FamilyRows) {
  await sql`delete from pii.family_exception where family_id = ${f.family}`;
  await sql`delete from year_programme where child_id in ${sql([f.riya, f.arjun])}`;
  await sql`update child set active = false where id in ${sql([f.riya, f.arjun])}`;
  await sql`update pii.parent set phone = null where parent_id in (select id from parent where family_id = ${f.family})`;
}

test.beforeAll(async () => {
  d = await aCare(sql, TAG);
});
test.afterAll(async () => {
  if (m) await leave(m);
  if (s) await forgetFamily(sql, s);
  await forgetCare(sql, d);
  await sql.end();
});

test("1. a family with both: school and daycare per child, each month's state, and the book and pay links", async ({ browser }) => {
  const [now, next] = [monthName(d.thisMonth), monthName(d.nextMonth)];
  // Riya: this month at Neev, paid to the rupee (payments cover the oldest charge first); next month at Gurukul, not paid,
  // behind a made-up charge due on this month's 1st, after this month's line (due when its window closed)
  await sql`
    insert into fee_charge (tenant_id, plan_id, family_id, kind, label, amount, due_on, note, recorded_by)
    values (${d.tenant}, ${d.plan}, ${d.family}, 'late_fee', ${`U166 ${TAG}`}, 100000, ${d.thisMonth}, 'a browser test', 'a browser test')`;
  const thisOne = await officeBooks(sql, d, d.riya, d.neev, d.thisMonth, weekOf("13:30", "17:30"));
  const [{ need }] = await sql<{ need: string }[]>`
    select (coalesce(sum(x.amount), 0) - (select coalesce(sum(p.amount), 0) from fee_payment p where p.family_id = ${d.family}))::text as need
    from fee_charge x, (select due_on, created_at, id from fee_charge where care_booking_id = ${thisOne} and kind = 'service') l
    where x.family_id = ${d.family} and (x.due_on, x.created_at, x.id) <= (l.due_on, l.created_at, l.id)
      and x.reverses is null and not exists (select 1 from fee_charge y where y.reverses = x.id)`;
  if (Number(need) > 0) await aPayment(sql, d, Number(need), "transfer", `U166 ${TAG}`, d.thisMonth);
  await officeBooks(sql, d, d.riya, d.gurukul, d.nextMonth, weekOf("09:00", "12:00"));

  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent");
  const children = page.getByRole("region", { name: "Your children" });
  const riya = children.getByRole("region", { name: `Riya${TAG} Testfamily` });
  const arjun = children.getByRole("region", { name: `Arjun${TAG} Testfamily` });
  await expect(riya.locator('[data-service="school"]')).toHaveCount(1);
  await expect(arjun.locator('[data-service="school"]')).toHaveCount(1);
  await expect(riya.locator('[data-service="daycare"]')).toHaveCount(2);
  await expect(riya.getByRole("listitem").filter({ hasText: now })).toContainText("Paid");
  await expect(riya.getByRole("listitem").filter({ hasText: now })).toContainText("Neev");
  const nextLine = riya.getByRole("listitem").filter({ hasText: next });
  await expect(nextLine).toContainText("Not paid");
  await expect(nextLine).toContainText("Gurukul");
  await expect(riya.locator('a[href="/parent/pay"]')).toHaveCount(1);
  await expect(riya.locator(`a[href="/parent/care/${ym(d.nextMonth)}/${d.riya}"]`)).toHaveText(`Change ${next}`);
  await expect(arjun.locator('[data-service="daycare"]')).toHaveCount(0);
  await expect(arjun.locator(`a[href="/parent/care/${ym(d.nextMonth)}/${d.arjun}"]`)).toHaveText(`Book ${next}`);
  await expect(page.getByText(`${next} bookings close on`)).toBeVisible();
  await context.close();
});

test("2. a daycare-only family: no school tag; this month's booking and next month not booked", async ({ browser }) => {
  const next = monthName(d.nextMonth);
  // a family made daycare-only: its daughter has no band and no programme, its son has left
  m = await aFamily(sql, `M${TAG}`);
  const kabir = m.riya;
  await sql`delete from year_programme where child_id = ${kabir}`;
  await sql`update child set active = false where id = ${m.arjun}`;
  await sql`update pii.child set birthday = (${d.nextMonth}::date - interval '5 years')::date where child_id = ${kabir}`;
  await officeBooks(sql, d, kabir, d.gurukul, d.thisMonth, weekOf("09:00", "17:30"));

  const context = await parentSignedIn(browser, await motherOf(m), m.phone);
  const page = await context.newPage();
  await page.goto("/parent");
  const child = page.getByRole("region", { name: "Your children" }).getByRole("region", { name: `RiyaM${TAG} Testfamily` });
  await expect(child.locator('[data-service="daycare"]')).toHaveCount(2);
  await expect(page.locator('[data-service="school"]')).toHaveCount(0);
  await expect(child.getByRole("listitem").filter({ hasText: monthName(d.thisMonth) })).toContainText("Gurukul");
  await expect(child.getByRole("listitem").filter({ hasText: next })).toContainText("Not booked");
  await expect(child.locator(`a[href="/parent/care/${ym(d.nextMonth)}/${kabir}"]`)).toHaveText(`Book ${next}`);
  await context.close();
});

test("3. a school-only family: no daycare tag, one quiet line for the family", async ({ browser }) => {
  const next = monthName(d.nextMonth);
  s = await aFamily(sql, `S${TAG}`);
  const context = await parentSignedIn(browser, await motherOf(s), s.phone);
  const page = await context.newPage();
  await page.goto("/parent");
  const children = page.getByRole("region", { name: "Your children" });
  for (const first of [`RiyaS${TAG}`, `ArjunS${TAG}`]) {
    const child = children.getByRole("region", { name: `${first} Testfamily` });
    await expect(child.locator('[data-service="school"]')).toHaveCount(1);
    await expect(child).not.toContainText("are open for");
  }
  // said once for the family, under the children (17 Dec audit: the same line under every child)
  await expect(children.getByText(`Daycare and after-school clubs are open for ${next}.`)).toHaveCount(1);
  await expect(page.locator('[data-service="daycare"]')).toHaveCount(0);
  await expect(page.getByText("Not booked")).toHaveCount(0);
  await context.close();
});
