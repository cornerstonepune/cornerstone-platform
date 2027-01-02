/**
 * U272 — transport and the office's charges (ADR 0272; Nimish, 21 Dec 2026). Never layout:
 *   1 School setup › Daycare and bus prices: the office adds a route with its fee a month (fill in, review, confirm) and it is listed
 *   2 the child's window on the family's page (ADR 0338): Put on the bus puts a child on the route from a month; the month is charged
 *     at once as a transport line of the route's fee, and the child shows on Daycare, clubs, bus for that month; Stop the bus reverses it
 *   3 Add a charge adds one line of the fee document (a late fee, with why) to a child's year
 *   4 an educator is refused the bus list and the routes
 *   5 a child with a year's transport fee and no route is said on the page, with a link to them in Fees
 * Rows: tests/family-rows.ts (Riya and Arjun). Money is never deleted: the made-up children leave the school.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { careWindow, placesIn } from "./family-page";
import { aFamily, type FamilyRows } from "./family-rows";
import { aPerson, forgetPerson } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U272${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const ROUTE = `Baner ${TAG}`;
const YEAR = "2027-28";
const MONTH = "2027-06"; // the 2027-28 fee year's first month: the month the list sends the office with
const EDUCATOR = { email: `u272-educator-${TAG.toLowerCase()}@cornerstone.test`, name: "U272 Educator", role: "educator", classes: [] };
const PASSWORD = "u272-a-long-test-password";
let f: FamilyRows;

test.beforeAll(async () => {
  f = await aFamily(sql, TAG);
  await aPerson(sql, { ...EDUCATOR, password: PASSWORD });
});
test.afterAll(async () => {
  await sql`update transport_route set active = false where name = ${ROUTE}`;
  await sql`update child set active = false where id in ${sql([f.riya, f.arjun])}`;
  await forgetPerson(sql, EDUCATOR.email);
  await sql.end();
});

const lines = (child: string) =>
  sql<{ kind: string; service: string | null; label: string; amount: string; month: string | null; note: string | null }[]>`
    select kind, service, label, amount::text, to_char(service_month, 'YYYY-MM') as month, note from fee_charge
    where child_id = ${child} order by created_at, kind = 'reversal'`;

test("1. the office adds a route with its fee a month", async ({ page }) => {
  await page.goto("/setup");
  await page.getByRole("link", { name: "Open Daycare and bus prices" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Daycare and bus prices");
  await page.getByRole("button", { name: "Add a route" }).first().click();
  const box = page.getByRole("dialog", { name: "Add a route" });
  await box.getByLabel("Route name").fill(ROUTE);
  await box.getByLabel("Stops").fill("Baner, Pashan");
  await box.getByLabel("Fee a month (₹)").fill("6,500");
  await box.getByRole("button", { name: "Review" }).click();
  await expect(box).toContainText("₹6,500 a month");
  await box.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("Route added.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Routes" }).getByRole("row").filter({ hasText: ROUTE })).toContainText("₹6,500");
});

test("2. Put on the bus, on the family's page, charges the month at once; Stop reverses it", async ({ page }) => {
  await (await careWindow(page, f.family, f.arjun, MONTH)).getByRole("button", { name: "Put on the bus" }).click();
  const box = page.getByRole("dialog", { name: `Bus for Arjun${TAG} Testfamily` });
  await box.getByLabel("Route").selectOption({ label: `${ROUTE} · ₹6,500 a month` });
  await box.getByLabel("Pickup point").fill("Baner gate");
  await expect(box.getByLabel("From month")).toHaveValue(MONTH);
  await box.getByRole("button", { name: "Review" }).click();
  await expect(box).toContainText("₹6,500 is charged for June 2027 now");
  await box.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("Transport saved. The first month is charged.")).toBeVisible();
  expect(await lines(f.arjun)).toContainEqual(
    expect.objectContaining({ kind: "service", service: "transport", label: `Transport · ${ROUTE}, June 2027`, amount: "6500.00", month: MONTH }),
  );

  const row = await placesIn(page, MONTH, `Arjun${TAG}`);
  await expect(row).toContainText(ROUTE);
  await expect(row).toContainText("Baner gate");
  await expect(row).toContainText("₹6,500");

  await row.getByRole("link", { name: /^Change, / }).click();
  await page.getByRole("dialog", { name: /'s daycare, clubs and bus$/ }).getByRole("button", { name: "Stop the bus" }).click();
  const stop = page.getByRole("dialog", { name: `Stop the bus for Arjun${TAG} Testfamily` });
  await stop.getByLabel("First month without the bus").fill(MONTH);
  await stop.getByRole("button", { name: "Review" }).click();
  await stop.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("Transport stopped.")).toBeVisible();
  const live = (await lines(f.arjun)).filter((l) => l.month === MONTH).reduce((t, l) => t + Number(l.amount), 0);
  expect(live).toBe(0);
});

test("3. Add a charge adds one line of the fee document, with why", async ({ page }) => {
  await page.goto(`/setup/families/${f.family}?year=${YEAR}`);
  await page.getByRole("button", { name: "Add a fee" }).click();
  const riya = page.getByRole("region", { name: "Children" }).getByRole("row").filter({ hasText: `Riya${TAG}` });
  await riya.getByRole("button", { name: "Add a charge" }).click();
  const box = page.getByRole("dialog", { name: `Add a charge for Riya${TAG} Testfamily · ${YEAR}` });
  await box.getByLabel("What").selectOption("late_fee");
  await box.getByLabel("Amount (₹)").fill("300");
  await box.getByLabel("Why").fill(`3 days late ${TAG}`);
  await box.getByRole("button", { name: "Review" }).click();
  await expect(box).toContainText("Late payment fee");
  await box.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("Charge added.")).toBeVisible();
  expect(await lines(f.riya)).toContainEqual(expect.objectContaining({ kind: "late_fee", label: "Late payment fee", amount: "300.00", note: `3 days late ${TAG}` }));
});

test("4. an educator is refused the bus list and the routes", async ({ browser }) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("School email").fill(EDUCATOR.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).toHaveURL(/\/my-day$/);
  for (const at of ["/fees/transport", "/setup/care"]) {
    await page.goto(at);
    await expect(page.getByRole("heading", { name: "Not one of your classes" })).toBeVisible();
    await expect(page.getByText(ROUTE)).toHaveCount(0);
  }
  await context.close();
});

test("5. a child with a year's transport fee and no route is said beside the bus, with the way to it in Fees (ADR 0330)", async ({ page }) => {
  await sql`
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, service, label, amount, due_on, recorded_by)
    select p.tenant_id, p.id, ${f.family}, ${f.riya}, 'service', 'transport', ${`Transport ${YEAR}`}, 20000, p.starts_on, 'a browser test'
    from fee_plan p where p.year_label = ${YEAR} and p.tenant_id = (select tenant_id from family where id = ${f.family})`;
  await page.goto(`/fees/transport?month=${MONTH}`); // the old address opens the list on its bus tag
  const said = page.getByRole("region", { name: "Daycare, clubs, bus", exact: true });
  await expect(said).toContainText(new RegExp(`(1 child has|\\d+ children have) a transport fee for ${YEAR} with no month`));
  await said.getByRole("link", { name: "See them in Fees" }).click();
  await expect(page).toHaveURL(/service=transport/);
  await expect(page.getByRole("region", { name: "All families" }).getByRole("row").filter({ hasText: `Riya${TAG}` })).toHaveCount(1);
});
