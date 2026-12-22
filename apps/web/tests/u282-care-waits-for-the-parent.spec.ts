/**
 * U282 — last month's daycare and clubs are shown to the parent, never booked for them (ADR 0284). Never layout.
 *   1 before the parent answers: the office sees who it waits for, the message says to confirm, and the family owes nothing for it
 *   2 the parent opens a week already filled in, presses Book, and only then is there a booking and a fee
 *   3 last month's club is marked; pressing Join joins it and charges it
 *   4 the office books, and joins the club, for a parent who said yes on the phone; the child leaves the waiting list
 * Made-up rows only (tests/care-rows.ts).
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aCare, forgetCare, liveBooking, monthName, ym, type CareRows } from "./care-rows";
import { parentSignedIn } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U282${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: CareRows;
let club: string;
/** the child, never Priya, the mother beside them (a text filter ignores case) */
const riya = () => new RegExp(`Riya${TAG}`);
const next = () => monthName(d.nextMonth);
const lines = async () =>
  sql<{ label: string; amount: string }[]>`
    select c.label, c.amount::text from fee_charge c where c.family_id = ${d.family} and c.kind = 'service' and c.service_month = ${d.nextMonth}::date
      and not exists (select 1 from fee_charge x where x.reverses = c.id) order by c.label`;

test.beforeAll(async () => {
  d = await aCare(sql, TAG);
  await sql`update pii.child set birthday = (${d.nextMonth}::date - interval '6 years')::date where child_id = ${d.arjun}`;
  for (const child of [d.riya, d.arjun]) {
    const [{ id }] = await sql<{ id: string }[]>`
      insert into care_booking (tenant_id, child_id, campus_id, month, version, status, by_office, recorded_by)
      values (${d.tenant}, ${child}, ${d.neev}, ${d.nextMonth}, 1, 'proposed', true, 'a browser test') returning id`;
    await sql`
      insert into care_booking_slot (tenant_id, booking_id, weekday, starts_at, ends_at, from_on, to_on)
      select ${d.tenant}, ${id}, w, '15:00', '17:00', ${d.nextMonth}::date, (${d.nextMonth}::date + interval '1 month - 1 day')::date from generate_series(1, 5) w`;
  }
  [{ id: club }] = await sql<{ id: string }[]>`
    insert into club (tenant_id, campus_id, name, monthly_fee, min_age_months) values (${d.tenant}, ${d.neev}, ${`Club${TAG}`}, 1500, 36) returning id`;
  for (const child of [d.riya, d.arjun]) await sql`
    insert into club_place (tenant_id, club_id, child_id, from_month, to_month, joined_by, stopped_by)
    values (${d.tenant}, ${club}, ${child}, ${d.nextMonth}, (${d.nextMonth}::date - interval '1 month')::date, 'a browser test', 'a browser test')`;
});
test.afterAll(async () => {
  await sql`update club set active = false where id = ${club}`;
  await forgetCare(sql, d);
  await sql.end();
});

test("1. until the parent answers, the office sees it waits and nothing is owed", async ({ page }) => {
  expect(await lines()).toEqual([]);
  await page.goto(`/fees/care?show=bookings&month=${ym(d.nextMonth)}`);
  const waiting = page.getByRole("table", { name: "Waiting for the parent" });
  await expect(waiting.getByRole("row").filter({ hasText: riya() })).toContainText("Not booked yet");
  await page.goto(`/fees/care?show=clubs&month=${ym(d.nextMonth)}`);
  await expect(page.getByRole("region", { name: "Clubs waiting for the parent" }).getByRole("listitem").filter({ hasText: `Riya${TAG}` })).toContainText(`Club${TAG}`);
  await page.goto(`/fees/care?show=tell&month=${ym(d.nextMonth)}&places=wait&q=Priya${TAG}`);
  const row = page.getByRole("region", { name: "Tell parents" }).getByRole("row").filter({ hasText: `Riya${TAG}` });
  await expect(row).toContainText("Daycare, not booked yet");
  await expect(row).toContainText(`Club${TAG}, not booked yet`);
  const res = await page.request.get((await row.getByRole("link", { name: `WhatsApp Priya${TAG}` }).getAttribute("href"))!, { maxRedirects: 0 });
  const text = new URL(res.headers()["location"]).searchParams.get("text")!;
  expect(text).toMatch(new RegExp(`already shows what \\*(Arjun${TAG} and Riya${TAG}|Riya${TAG} and Arjun${TAG})\\* had in ${monthName(d.thisMonth)}`));
  expect(text).toContain("*Nothing is booked or charged until you confirm.*");
  // the sections and the numbered steps arrive on their own lines, as WhatsApp draws them
  expect(text).toMatch(/\n\n\*HOW TO BOOK\*\n\n1\. .+\n\S+\n\n2\. .+\n\n3\. .+\n\n4\. .+\n\n/);
  expect(text).toMatch(/\n\n\*NEED HELP\?\*\n\n• .+\n• .+\n\nCornerstone School$/);
  expect(text).not.toMatch(/[{}]/);
});

test("2. the parent finds last month's week filled in and books it with one press", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent");
  await page.getByRole("region", { name: new RegExp(`^Riya${TAG}`) }).getByRole("link", { name: `Book ${next()}` }).click();
  await expect(page.getByText(`Nothing is booked or charged until you press Book ${next()}.`)).toBeVisible();
  await expect(page.getByRole("link", { name: "Report a problem" })).toHaveAttribute("href", "/parent/send?type=daycare");
  await expect(page.getByLabel("Monday from")).toHaveValue("15:00");
  await expect(page.getByLabel("Friday to")).toHaveValue("17:00");
  await expect(page.getByText("₹4,000 = 2 × ₹2,000")).toBeVisible();
  expect(await lines()).toEqual([]);
  await page.getByRole("button", { name: `Book ${next()}` }).click();
  await expect(page.getByText(/^Booked\./)).toBeVisible();
  expect(await liveBooking(sql, d.riya, d.nextMonth)).toMatchObject({ status: "booked", fee: "4000.00", by_office: false });
  expect((await lines()).map((l) => l.amount)).toEqual(["4000.00"]);
  await context.close();
});

test("3. last month's club is marked, and Join is what joins it", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/care/clubs");
  // a child's clubs are cards under their name (ADR 0279)
  const row = page.getByRole("region", { name: `Riya${TAG}'s clubs` }).getByRole("listitem").filter({ hasText: `Club${TAG}` }).filter({ hasText: `Had it in ${monthName(d.thisMonth)}` });
  await expect(row).toHaveCount(1);
  await row.getByRole("button", { name: `Join from ${next()}` }).click();
  await expect(page.getByRole("listitem").filter({ hasText: `Club${TAG}` }).filter({ hasText: "In it" })).toHaveCount(1);
  await expect(page.getByText(`Had it in ${monthName(d.thisMonth)}`)).toHaveCount(1); // Arjun's still waits
  expect((await lines()).map((l) => l.amount).sort()).toEqual(["1500.00", "4000.00"]);
  await context.close();
});

test("4. the office books for a parent who said yes to it", async ({ page }) => {
  await page.goto(`/fees/care?show=bookings&month=${ym(d.nextMonth)}`);
  const waiting = page.getByRole("table", { name: "Waiting for the parent" });
  await expect(waiting.getByRole("row").filter({ hasText: riya() })).toHaveCount(0);
  // the parent's first answer is not a changed booking
  const bookings = page.getByRole("region", { name: "Bookings" });
  const booked = bookings.getByRole("row").filter({ hasText: riya() });
  await expect(bookings.getByRole("row").nth(1)).toBeVisible();
  for (let n = 0; n < 20 && !(await booked.count()); n++) {
    const at = page.url();
    await bookings.getByRole("link", { name: /Later/ }).click();
    await expect(page).not.toHaveURL(at);
    await expect(bookings.getByRole("row").nth(1)).toBeVisible();
  }
  await expect(booked).toContainText("by parent");
  await expect(booked).not.toContainText("changed");
  await page.goto(`/fees/care?show=bookings&month=${ym(d.nextMonth)}`);
  await waiting.getByRole("row").filter({ hasText: `Arjun${TAG}` }).getByRole("link", { name: /^Book for/ }).click();
  await page.getByRole("button", { name: /^Book for/ }).click();
  await expect(page.getByText("Booking changed.")).toBeVisible();
  expect(await liveBooking(sql, d.arjun, d.nextMonth)).toMatchObject({ status: "booked", fee: "4000.00", by_office: true });
  await expect(waiting.getByRole("row").filter({ hasText: `Arjun${TAG}` })).toHaveCount(0);
  await page.goto(`/fees/care?show=clubs&month=${ym(d.nextMonth)}`);
  await page.getByRole("button", { name: new RegExp(`^Join Club${TAG} for Arjun${TAG}`) }).click();
  await expect(page.getByText("Joined the club.")).toBeVisible();
  expect((await lines()).map((l) => l.amount).sort()).toEqual(["1500.00", "1500.00", "4000.00", "4000.00"]);
});
