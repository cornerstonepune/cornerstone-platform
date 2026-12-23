/**
 * A club the school has stopped (`club.active` false) waits for nobody: a child who had it last month is not on the office's
 * Clubs or Tell parents list for it, and the parent is not offered it. Never layout.
 * Made-up rows only (tests/care-rows.ts).
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aCare, forgetCare, ym, type CareRows } from "./care-rows";
import { parentSignedIn } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `STOP${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const RUNS = `Runs${TAG}`;
const STOPPED = `Stopped${TAG}`;
let d: CareRows;
const clubs: string[] = [];

test.beforeAll(async () => {
  d = await aCare(sql, TAG);
  for (const [name, active] of [[RUNS, true], [STOPPED, false]] as const) {
    const [{ id }] = await sql<{ id: string }[]>`
      insert into club (tenant_id, campus_id, name, monthly_fee, min_age_months, active) values (${d.tenant}, ${d.neev}, ${name}, 1500, 36, ${active}) returning id`;
    clubs.push(id);
    await sql`
      insert into club_place (tenant_id, club_id, child_id, from_month, to_month, joined_by, stopped_by)
      values (${d.tenant}, ${id}, ${d.riya}, ${d.nextMonth}, (${d.nextMonth}::date - interval '1 month')::date, 'a browser test', 'a browser test')`;
  }
});
test.afterAll(async () => {
  if (clubs.length) await sql`update club set active = false where id in ${sql(clubs)}`;
  await forgetCare(sql, d);
  await sql.end();
});

test("the office waits only for the club that still runs", async ({ page }) => {
  await page.goto(`/fees/care?show=clubs&month=${ym(d.nextMonth)}`);
  const row = page.getByRole("region", { name: "Clubs waiting for the parent" }).getByRole("listitem").filter({ hasText: `Riya${TAG}` });
  await expect(row).toContainText(RUNS);
  await expect(row).not.toContainText(STOPPED);
  await page.goto(`/fees/care?show=tell&month=${ym(d.nextMonth)}&places=wait&q=Priya${TAG}`);
  const told = page.getByRole("region", { name: "Tell parents" }).getByRole("row").filter({ hasText: `Riya${TAG}` });
  await expect(told).toContainText(`${RUNS}, not booked yet`);
  await expect(told).not.toContainText(STOPPED);
});

test("the parent is offered only the club that still runs", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/care/clubs");
  await expect(page.getByRole("listitem").filter({ hasText: RUNS }).first()).toBeVisible();
  await expect(page.getByText(STOPPED)).toHaveCount(0);
  await context.close();
});
