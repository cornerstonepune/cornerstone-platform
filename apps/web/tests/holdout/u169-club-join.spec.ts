/**
 * U169, hidden — SO-care frame 7 holds the money and access rules (ticket #1138; ADR 0170):
 *   a the page names only the family's own children, and a join form sent with another family's child id places and
 *     charges nothing
 *   b clicking "Join from <Month>" twice (a second tab opened before the first click) leaves one place and one charge
 *   c a place the office opened in a past month (its first month charged, next month charged by the run) is stopped by
 *     the parent from the first month still open: "Stop after <this month>" closes the place after this month and
 *     reverses next month's charge (PR #1198 review: the page must send `stop_month`, never the month after
 *     `last_charged`)
 * The database's own rules (age, capacity, the monthly run, a stop, a club hour not daycare) are held by
 * packages/engine/tests/holdout/test_club_money_hidden.py. Made-up rows only (tests/club-rows.ts).
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aClubs, clubMoney, forgetClubs, monthName, officeJoins, type ClubRows } from "../club-rows";
import { parentSignedIn } from "../parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U169H${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: ClubRows;

test.beforeAll(async () => {
  d = await aClubs(sql, TAG);
  await sql`update pii.child set birthday = (${d.nextMonth}::date - interval '6 years')::date where child_id = ${d.other.riya}`;
});
test.afterAll(async () => {
  await forgetClubs(sql, d);
  await sql.end();
});

test("a. another family's child: never shown, and a changed form places and charges nothing", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/care/clubs");
  expect(await page.content()).not.toContain(`RiyaX${TAG}`);
  const skating = page.getByRole("region", { name: new RegExp(`Riya${TAG}`) }).getByRole("row", { name: new RegExp(`Skating${TAG}`) });
  await page.evaluate((id) => {
    for (const el of document.querySelectorAll<HTMLInputElement>('input[name="child"]')) el.value = id;
  }, d.other.riya);
  await skating.getByRole("button", { name: `Join from ${monthName(d.nextMonth)}` }).click();
  await page.waitForLoadState("networkidle");
  expect(await clubMoney(sql, d.other.riya, d.skating)).toEqual({ places: [], lines: [] });
  expect(await page.content()).not.toContain(`RiyaX${TAG}`);
  await context.close();
});

test("b. joining twice from two tabs: one place, one charge", async ({ browser }) => {
  const next = monthName(d.nextMonth);
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const one = await context.newPage();
  const two = await context.newPage();
  const row = (p: typeof one) =>
    p.getByRole("region", { name: new RegExp(`Arjun${TAG}`) }).getByRole("row", { name: new RegExp(`Taekwondo${TAG}`) });
  await one.goto("/parent/care/clubs");
  await two.goto("/parent/care/clubs");
  await row(one).getByRole("button", { name: `Join from ${next}` }).click();
  await expect(row(one)).toContainText("In it");
  await row(two).getByRole("button", { name: `Join from ${next}` }).click();
  await expect(row(two)).toContainText("In it");
  const held = await clubMoney(sql, d.arjun, d.taekwondo);
  expect(held.places).toHaveLength(1);
  expect(held.lines).toEqual([{ kind: "service", service: "after_school", amount: "1500.00", service_month: d.nextMonth }]);
  await context.close();
});

test("c. a place opened in a past month is stopped from the first open month, and later charges are reversed", async ({ browser }) => {
  const [{ last, now }] = await sql<{ last: string; now: string }[]>`
    select (${d.nextMonth}::date - interval '2 months')::date::text as last, (${d.nextMonth}::date - interval '1 month')::date::text as now`;
  await sql`
    insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent, benefit_cap,
                          late_fee_per_day, referral_amount, switching_months, match_days, rules)
    select ${d.tenant}, ${`club test ${last}`}, ${last}::date, (${last}::date + interval '1 month' - interval '1 day')::date, 0, 0, 0, 0, 0, 0, 0, 'copied'
    where not exists (select 1 from fee_plan where tenant_id = ${d.tenant} and ${last}::date between starts_on and ends_on)
    on conflict do nothing`;
  const place = await officeJoins(sql, d, d.riya, d.taekwondo, last);
  await sql`select club_charge(${d.tenant}, ${d.nextMonth}::date, ${place}, 'the run')`;
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/care/clubs");
  const row = page.getByRole("region", { name: new RegExp(`Riya${TAG}`) }).getByRole("row", { name: new RegExp(`Taekwondo${TAG}`) });
  await expect(row).toContainText("In it");
  await row.getByRole("button", { name: `Stop after ${monthName(now)}` }).click();
  await expect(row.getByRole("button", { name: `Join from ${monthName(d.nextMonth)}` })).toBeVisible();
  const [held] = await sql<{ to_month: string }[]>`select to_month::text from club_place where id = ${place}`;
  expect(held.to_month).toBe(now);
  const lines = await sql<{ kind: string; amount: string; service_month: string }[]>`
    select kind, amount::text, service_month::text from fee_charge where club_place_id = ${place}
    order by service_month, kind = 'reversal'`;
  expect([...lines]).toEqual([
    { kind: "service", amount: "1500.00", service_month: last },
    { kind: "service", amount: "1500.00", service_month: d.nextMonth },
    { kind: "reversal", amount: "-1500.00", service_month: d.nextMonth },
  ]);
  await context.close();
});
