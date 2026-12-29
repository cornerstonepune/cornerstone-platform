/**
 * U285 — the parent's daycare message is one press away wherever the office is (Nimish, 22 Dec 2026: "shouldnt there be a direct send on
 * whatsapp link?"; ADR 0280). Never layout.
 *   1 the family's page has the button beside each parent with a number: the parent's chat opens with the message and their own link in it
 *   2 Bookings has it beside each child who waits for the parent
 * Both only while the month's booking is open. Made-up rows only (tests/care-rows.ts).
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aCare, forgetCare, ym, type CareRows } from "./care-rows";
import { messageAbout } from "./family-page";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U285${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: CareRows;
let open: boolean;
const links = async () => (await sql<{ n: number }[]>`select count(*)::int as n from parent_wa_link where parent_id = ${d.mother}`)[0].n;

test.beforeAll(async () => {
  d = await aCare(sql, TAG);
  [{ open }] = await sql<{ open: boolean }[]>`select open from pii.parent_care(${d.mother}, ${d.nextMonth}::date) limit 1`;
  const [{ id }] = await sql<{ id: string }[]>`
    insert into care_booking (tenant_id, child_id, campus_id, month, version, status, by_office, recorded_by)
    values (${d.tenant}, ${d.riya}, ${d.neev}, ${d.nextMonth}, 1, 'proposed', true, 'a browser test') returning id`;
  await sql`
    insert into care_booking_slot (tenant_id, booking_id, weekday, starts_at, ends_at, from_on, to_on)
    select ${d.tenant}, ${id}, w, '15:00', '17:00', ${d.nextMonth}::date, (${d.nextMonth}::date + interval '1 month - 1 day')::date from generate_series(1, 5) w`;
});
test.afterAll(async () => {
  await forgetCare(sql, d);
  await sql.end();
});

/** What the press opens: the parent's own chat, with their name and a link that is theirs. */
async function pressed(page: Page, href: string) {
  const res = await page.request.get(href, { maxRedirects: 0 });
  const to = new URL(res.headers()["location"]);
  expect(to.origin + to.pathname).toBe(`https://wa.me/91${d.phone.replace(/\D/g, "").slice(-10)}`);
  expect(to.searchParams.get("text")).toContain(`Hello Priya${TAG},`);
  expect(to.searchParams.get("text")).toMatch(/\/parent\/[a-z0-9-]+-[a-z2-9]{16}\n/);
}

test("1. the family's Message window sends the booking link, while the month's booking is open", async ({ page }) => {
  const box = await messageAbout(page, d.family, open ? "Daycare booking" : "Something else", `Priya${TAG}`);
  await expect(box.getByRole("radio", { name: "Daycare booking" })).toHaveCount(open ? 1 : 0);
  const send = box.getByRole("link", { name: `Send daycare booking link: WhatsApp Priya${TAG}` });
  await expect(send).toHaveCount(open ? 1 : 0);
  if (!open) return;
  expect(await links(), "looking makes no link").toBe(0);
  await pressed(page, (await send.getAttribute("href"))!);
  expect(await links()).toBe(1);
});

test("2. Bookings sends it from the child who waits", async ({ page }) => {
  await page.goto(`/fees/care?show=bookings&month=${ym(d.nextMonth)}`);
  const row = page.getByRole("table", { name: "Waiting for the parent" }).getByRole("row").filter({ hasText: new RegExp(`Riya${TAG}`) });
  await expect(row).toContainText("Not booked yet");
  const send = row.getByRole("link", { name: `WhatsApp Priya${TAG}` });
  await expect(send).toHaveCount(open ? 1 : 0);
  if (open) await pressed(page, (await send.getAttribute("href"))!);
});
