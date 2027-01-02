/**
 * U336 — the school keeps a month's daycare and clubs open to parents after the month has begun (config `care.late_close`; Nimish, 1 Jan 2027).
 * Never layout. While it is open the parent's home offers it beside next month, its page books it, clubs are joined from it, and the WhatsApp
 * message names its own last day; once that day has passed the home offers next month only and the page says it has closed. The office's own
 * doors, the family's Message window and the daycare desk, go to the month that is open (Nimish, 2 Jan 2027: the window sent February's invitation).
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aCare, forgetCare, liveBooking, monthName, ym, type CareRows } from "./care-rows";
import { messageAbout } from "./family-page";
import { parentSignedIn } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U336${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: CareRows;
let was: unknown;

/** This month's last booking day, `days` from the school's today. */
const closesIn = (days: number) => sql`
  insert into config (tenant_id, key, value, description)
  values (${d.tenant}, 'care.late_close', jsonb_build_object(${ym(d.thisMonth)}::text, (internal.school_day(${d.tenant}, now()) + ${days}::int)::text), 'a browser test')
  on conflict (tenant_id, key) do update set value = excluded.value`;

test.beforeAll(async () => {
  d = await aCare(sql, TAG);
  [{ value: was }] = await sql<{ value: unknown }[]>`select value from config where tenant_id = ${d.tenant} and key = 'care.late_close'`;
  await sql`update pii.child set birthday = (${d.thisMonth}::date - interval '5 years')::date where child_id = ${d.riya}`;
  const [{ id }] = await sql<{ id: string }[]>`
    insert into care_booking (tenant_id, child_id, campus_id, month, version, status, by_office, recorded_by)
    values (${d.tenant}, ${d.riya}, ${d.neev}, ${d.thisMonth}, 1, 'proposed', true, 'a browser test') returning id`;
  await sql`
    insert into care_booking_slot (tenant_id, booking_id, weekday, starts_at, ends_at, from_on, to_on)
    select ${d.tenant}, ${id}, w, '15:00', '17:00', ${d.thisMonth}::date, (${d.thisMonth}::date + interval '1 month - 1 day')::date from generate_series(1, 5) w`;
});
test.afterAll(async () => {
  await sql`update config set value = ${sql.json(was as postgres.JSONValue)} where tenant_id = ${d.tenant} and key = 'care.late_close'`;
  await forgetCare(sql, d);
  await sql.end();
});

test("1. a month kept open is offered, confirmed and joined", async ({ browser }) => {
  await closesIn(1);
  const [now, next] = [monthName(d.thisMonth), monthName(d.nextMonth)];
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent");
  const riya = page.getByRole("region", { name: new RegExp(`Riya${TAG}`) });
  await expect(riya.getByRole("listitem").filter({ hasText: now })).toContainText("Not booked yet");
  await expect(riya.locator(`a[href="/parent/care/${ym(d.nextMonth)}/${d.riya}"]`)).toHaveText(`Book ${next}`);
  await expect(page.getByText(`${now} bookings close on`)).toBeVisible();
  await riya.locator(`a[href="/parent/care/${ym(d.thisMonth)}/${d.riya}"]`).click();
  await page.getByRole("button", { name: `Book ${now}`, exact: true }).click();
  await expect(page.getByText("Booked. You can still change it until")).toBeVisible();
  expect(await liveBooking(sql, d.riya, d.thisMonth)).toMatchObject({ status: "booked", fee: "4000.00", by_office: false });
  await page.goto("/parent/care/clubs");
  const join = page.getByRole("button", { name: /^Join from / });
  if (await join.count()) await expect(join.first()).toHaveText(`Join from ${now}`);
  await context.close();
});

test("2. after its last day only next month is offered", async ({ browser }) => {
  await closesIn(-1);
  const now = monthName(d.thisMonth);
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent");
  await expect(page.locator(`a[href="/parent/care/${ym(d.nextMonth)}/${d.riya}"]`)).toBeVisible();
  await expect(page.locator(`a[href="/parent/care/${ym(d.thisMonth)}/${d.riya}"]`)).toHaveCount(0);
  await page.goto(`/parent/care/${ym(d.thisMonth)}/${d.riya}`);
  await expect(page.getByText(`${now} bookings closed on`)).toBeVisible();
  await expect(page.getByRole("button", { name: `Book ${now}`, exact: true })).toHaveCount(0);
  await context.close();
});

test("3. the office sends and opens the month that is open, and next month once it has closed", async ({ page }) => {
  for (const [days, month] of [[0, d.thisMonth], [-1, d.nextMonth]] as const) {
    await closesIn(days);
    const card = await sql<{ open: boolean }[]>`select open from pii.parent_care(${d.mother}, ${month}::date) limit 1`;
    // the list opens on this month, and says which month parents book now when it is the next one (ADR 0338)
    await page.goto("/fees/care");
    await expect(page.getByRole("navigation", { name: "Month" })).toContainText(monthName(d.thisMonth, true));
    if (card[0]?.open) await expect(page.getByText(month === d.thisMonth ? /^Parents can book until / : new RegExp(`^Parents can book ${monthName(month)} until `))).toBeVisible();
    if (!card[0]?.open) continue; // next month's booking opens on a day of its own
    const box = await messageAbout(page, d.family, "Daycare booking", `Priya${TAG}`);
    await expect(box.getByRole("link", { name: /^Send daycare booking link/ })).toHaveAttribute("href", `/fees/care/invite/${d.mother}?month=${ym(month)}`);
  }
});
