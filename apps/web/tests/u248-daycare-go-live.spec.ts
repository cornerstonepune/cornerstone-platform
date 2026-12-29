/**
 * U248 — daycare and clubs ready for real parents (ADR 0248; found walking the live site as the demo parent, 17 Dec 2026).
 * Never layout. The checks:
 *   1 a child with no birthday: the parent's daycare page asks for the date of birth instead of a week that cannot be booked
 *   2 the office adds the missing birthday on the family page; the database keeps who added it; a birthday on record shows
 *     "on record" and no button
 *   3 a daycare month not due yet shows under "Coming up", with how to pay and the claim form (on a month's last day, next
 *     month's is due today and shows as due now instead)
 *   4 the office's desk: the Bookings tab says a booking was made by the parent; the Clubs tab lists a parent's club place;
 *     the club month is due on the last day of the month before, as daycare is
 * Made-up rows only (tests/club-rows.ts: two families, clubs named with the tag, next month's window held open).
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aClubs, forgetClubs, type ClubRows } from "./club-rows";
import { aFamily, type FamilyRows } from "./family-rows";
import { parentSignedIn } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U248${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: ClubRows;
let y: FamilyRows; // a family of this spec's own: its money stays, so it is never deleted
let yMother: string;
let neev: string;
const ym = (m: string) => m.slice(0, 7);

test.beforeAll(async () => {
  d = await aClubs(sql, TAG);
  [{ id: neev }] = await sql<{ id: string }[]>`select id from campus where tenant_id = ${d.tenant} and name = 'Neev'`;
  // the spec's own family: Riya has a birthday and her mother books next month; Arjun has none
  y = await aFamily(sql, `Y${TAG}`);
  [{ id: yMother }] = await sql<{ id: string }[]>`
    select p.id from parent p join pii.parent pp on pp.parent_id = p.id where p.family_id = ${y.family} and pp.first_name = ${`Priya${y.tag}`}`;
  await sql`update pii.child set birthday = (${d.nextMonth}::date - interval '5 years')::date where child_id = ${y.riya}`;
  const week = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, starts_at: "13:30", ends_at: "17:30" }));
  await sql`select pii.parent_book_care(${yMother}, ${y.riya}, ${neev}, ${d.nextMonth}::date, ${sql.json(week)})`;
  // the month after next, booked by the office: due on next month's last day, so never due today whatever the date
  await sql`
    insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent, benefit_cap,
                          late_fee_per_day, referral_amount, switching_months, match_days, rules)
    select ${d.tenant}, ${`u248 ${d.nextMonth}`}, (${d.nextMonth}::date + interval '1 month')::date, (${d.nextMonth}::date + interval '13 months')::date, 0, 0, 0, 0, 0, 0, 0, 'copied'
    where not exists (select 1 from fee_plan where tenant_id = ${d.tenant} and (${d.nextMonth}::date + interval '1 month')::date between starts_on and ends_on)
    on conflict do nothing`;
  await sql`select care_book(${d.tenant}, ${y.riya}, ${neev}, (${d.nextMonth}::date + interval '1 month')::date, ${sql.json(week)}, 'a browser test', true)`;
  // the first family's mother joins Taekwondo for Riya
  await sql`select pii.parent_club(${d.mother}, ${d.riya}, ${d.taekwondo}, ${d.nextMonth}::date, true)`;
});
test.afterAll(async () => {
  await forgetClubs(sql, d);
  await sql`update child set active = false where id in ${sql([y.riya, y.arjun])}`;
  await sql.end();
});

test("1. no birthday: the daycare page asks for the date of birth, with no week to book", async ({ browser }) => {
  const context = await parentSignedIn(browser, yMother, y.phone);
  const page = await context.newPage();
  await page.goto(`/parent/care/${ym(d.nextMonth)}/${y.arjun}`);
  const main = page.getByRole("main");
  await expect(main.getByText(/the school needs Arjun.*'s date of birth/)).toBeVisible();
  await expect(main.getByRole("button", { name: /^Book / })).toHaveCount(0);
  await context.close();
});

test("2. the office adds a missing birthday on the family page, once", async ({ page }) => {
  await page.goto(`/setup/families/${y.family}?tab=details`);
  const children = page.getByRole("region", { name: "Children" });
  await expect(children.getByRole("row").filter({ hasText: `Riya${y.tag}` })).toContainText("on record");
  await children.getByRole("button", { name: `Add birthday Arjun${y.tag}` }).click();
  await children.getByRole("textbox", { name: "Birthday" }).fill("2019-03-04");
  await children.getByRole("button", { name: "Save birthday" }).click();
  await expect(children.getByRole("row").filter({ hasText: `Arjun${y.tag}` })).toContainText("on record");
  const [row] = await sql<{ birthday: string; by: string | null }[]>`
    select birthday::text, birthday_by as by from pii.child where child_id = ${y.arjun}`;
  expect(row.birthday).toBe("2019-03-04");
  expect(row.by).toBeTruthy();
  await page.reload();
  await expect(children.getByRole("row").filter({ hasText: `Arjun${y.tag}` })).toContainText("on record");
  await expect(children.getByRole("button", { name: `Add birthday Arjun${y.tag}` })).toHaveCount(0);
  // the door never changes a birthday on record
  await expect(sql`select pii.office_add_birthday(${d.tenant}, ${y.arjun}, '2018-01-01'::date, 'a browser test')`).rejects.toThrow(/already has a birthday/);
});

test("3. a daycare month not due yet shows under Coming up, with how to pay", async ({ browser }) => {
  // what falls due before today is paid in the due-now card; what is left of the month after next is due on next month's last day
  const [{ due, upcoming }] = await sql<{ due: number; upcoming: number }[]>`
    select coalesce(sum(amount) filter (where due_on <= internal.school_day(tenant_id, now())), 0)::float8 as due,
           coalesce(sum(amount) filter (where due_on > internal.school_day(tenant_id, now())), 0)::float8 as upcoming
    from fee_charge f where family_id = ${y.family} and not exists (select 1 from fee_charge x where x.reverses = f.id) and reverses is null`;
  const context = await parentSignedIn(browser, yMother, y.phone);
  const page = await context.newPage();
  await page.goto("/parent/pay");
  const main = page.getByRole("main");
  if (due > 0) {
    // the last day of a month: next month's daycare is due today, so it is the due-now card's; the month after it still shows as coming up (ADR 0280)
    await expect(main.getByText(/Due now\s*₹8,000/)).toBeVisible();
    await expect(main.getByRole("list", { name: "Coming up" }).getByRole("listitem")).toHaveCount(1);
  } else {
    const coming = main.getByRole("list", { name: "Coming up" });
    await expect(coming.getByRole("listitem")).toHaveCount(2);
    await expect(coming).toContainText(`Riya${y.tag}`);
    await expect(coming).toContainText("Due by");
    expect(upcoming).toBe(16000);
    await expect(main.getByText(/Coming up\s*₹16,000/)).toBeVisible();
    await expect(main.getByRole("heading", { name: "How to pay" })).toBeVisible();
    await expect(main.getByLabel("Amount you paid")).toHaveValue("16000");
  }
  await context.close();
});

test("4. the office sees who booked, and every club place of the month", async ({ page }) => {
  await page.goto(`/fees/care?show=bookings&month=${ym(d.nextMonth)}`);
  const bookings = page.getByRole("region", { name: "Bookings" });
  const riya = bookings.getByRole("row").filter({ hasText: `Riya${y.tag}` });
  await expect(bookings.getByRole("row").nth(1)).toBeVisible(); // drawn, before its pages are walked
  // the table pages at 10 rows: walk the pages until the row shows
  for (let n = 0; n < 20 && !(await riya.count()); n++) {
    const later = bookings.getByRole("link", { name: /Later/ });
    if (!(await later.count())) break;
    const at = page.url();
    await later.click();
    await expect(page).not.toHaveURL(at);
    await expect(bookings.getByRole("row").nth(1)).toBeVisible();
  }
  await expect(riya).toContainText("by parent");

  await page.goto(`/fees/care?show=clubs&month=${ym(d.nextMonth)}`);
  const clubs = page.getByRole("region", { name: "Clubs" });
  const place = clubs.getByRole("row").filter({ hasText: `Taekwondo${TAG}` });
  await expect(place).toContainText(`Riya${TAG}`);
  await expect(place).toContainText("by parent");
  await expect(place).toContainText("₹1,500");
  // a club month is due with daycare, on the last day of the month before (ADR 0248 item 7)
  const [line] = await sql<{ due: string; last: string }[]>`
    select due_on::text as due, (${d.nextMonth}::date - 1)::text as last from fee_charge
    where child_id = ${d.riya} and service = 'after_school' and service_month = ${d.nextMonth}::date and reverses is null`;
  expect(line.due).toBe(line.last);
});
