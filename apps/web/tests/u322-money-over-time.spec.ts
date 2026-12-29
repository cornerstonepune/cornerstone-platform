/**
 * U322 — money in, money out, and a profit and loss whose every line opens (ADR 0322; Nimish, 29 Dec 2026: "each of the heads, like just say
 * salaries, etc. This should be clickable ... past quarters", "the P&L for the last month, last quarter, or expenses for last month"). Checks, never layout:
 *   1 a period and the one before it: a quarter still running is set beside as many months of the last one, and quarters start in April
 *   2 a line's months add up to its period; a month with no pay closed is not known, never a saving; with no cost at all there is no profit
 *   3 how far a figure moved is said only where a percentage says something, and missing months are said as a person says them
 *   4 an owner opens rent from Money out, presses the month before on its bars, sees its bill, and picks a quarter
 *   5 the coordinator is told Money out is not theirs, and no figure is shown
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { periodOf, sayMonths } from "../app/(app)/setup/finance/period";
import type { Line, Month } from "../app/(app)/setup/finance/profit/levels";
import { moved, overTime, readFrom, sayList } from "../app/(app)/setup/finance/profit/over-time";
import { FAKE_STAFF } from "./fake-names";
import { TEST_STAFF } from "./global-setup";
import { sessionFor } from "./inventory-fixtures";
import { aPerson, forgetPerson } from "./rows";

test("1. a period, and the one it is set beside", () => {
  const running = periodOf("2026-11", "quarter", "2026-11");
  expect([running.from, running.to, running.soFar, running.was]).toEqual(["2026-10", "2026-11", true, ["2026-07", "2026-08"]]);
  const whole = periodOf("2026-08", "quarter", "2026-11");
  expect([whole.from, whole.to, whole.soFar, whole.was]).toEqual(["2026-07", "2026-09", false, ["2026-04", "2026-06"]]);
  const year = periodOf("2027-02", "year", "2027-02");
  expect([year.from, year.to, year.was]).toEqual(["2026-04", "2027-02", ["2025-04", "2026-02"]]);
  expect(periodOf("2027-01", "month", "2027-01").was).toEqual(["2026-12", "2026-12"]);
  expect([sayMonths("2026-10", "2026-12"), sayMonths("2026-12", "2027-02"), sayMonths("2026-10", "2026-10")]).toEqual(["Oct to Dec 2026", "Dec 2026 to Feb 2027", "Oct 2026"]);
});

const line = (side: Line["side"], what: string, head: string, level: Line["level"], amount: number, ord: number): Line => ({ side, what, head, level, ord, business: "school", amount, unsaid: 0 });
const month = (m: string, pay: number | null, rent: number): Month => ({
  month: m,
  lines: [line("income", "Tuition", "Tuition", "income", 1000, 1), ...(pay === null ? [] : [line("cost", "Salaries", "Teachers", "teaching", pay, 2)]), ...(rent ? [line("cost", "Rent", "Rent", "campus", rent, 3)] : [])],
});

test("2. months add up to the period, and what nobody entered is not known", () => {
  const p = periodOf("2026-06", "quarter", "2026-09");
  const g = overTime([month("2026-04", 300, 200), month("2026-05", 300, 200), month("2026-06", null, 250)], p);
  const row = (id: string) => g.rows.find((r) => r.head === id || r.id === id)!;
  expect([row("Rent").now, row("Rent").trend, row("Teachers").now]).toEqual([650, [200, 200, 250], 600]);
  expect(row("Teachers").trend, "June has no pay closed, so it draws no fall").toEqual([300, 300]);
  expect([row("income").now, row("cm1").now, row("pat").now, g.out.now]).toEqual([3000, 2400, 1750, 1250]);
  expect(g.missing).toEqual({ pay: ["2026-06"], bills: [] });
  expect(readFrom(p)).toBe("2026-01");
  const june = overTime([month("2026-05", 300, 200), month("2026-06", null, 250)], periodOf("2026-06", "month", "2026-09"));
  expect(june.rows.find((r) => r.head === "Teachers")!.unknown).toEqual({ now: true, was: false });
  expect([june.paid, g.paid], "a month without its salaries is not set beside another").toEqual([{ now: false, was: true }, { now: false, was: false }]);
  expect(overTime([month("2026-06", null, 0)], periodOf("2026-06", "month", "2026-09")).known, "fees and no cost: no profit to say").toEqual({ now: false, was: false });
});

test("3. a move is said as a percentage only where that says something", () => {
  expect([moved(103, 100), moved(97, 100), moved(100, 100), moved(100, 0), moved(100, -50), moved(5000, 100)]).toEqual(["3% more", "3% less", "the same", "", "", ""]);
  expect([sayList([]), sayList(["2026-12"]), sayList(["2026-10", "2026-11", "2026-12"]), sayList(["2026-04", "2026-06", "2026-12"])]).toEqual(["", "Dec 2026", "Oct to Dec 2026", "Apr, Jun and Dec 2026"]);
});

test.describe("on the site", () => {
  test.describe.configure({ mode: "serial" });
  const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
  const OWNER = { email: "u322-owner@cornerstone.test", name: FAKE_STAFF[4], role: "owner", classes: [], subjects: [] };
  const VENDOR = `Made-up Landlord ${Date.now()}`;
  const ENTITY = `Made-up Estates ${Date.now()}`;
  const as = async (browser: Browser, email: string) => {
    const context = await browser.newContext({ baseURL: "http://localhost:3100" });
    await context.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
    return context.newPage();
  };

  test.beforeAll(async () => {
    await aPerson(sql, OWNER);
    const [{ id }] = await sql<{ id: string }[]>`insert into pii.legal_entity (tenant_id, name) select id, ${ENTITY} from tenant where slug = 'cornerstone-pune' returning id::text`;
    for (const [month, amount] of [["2021-05-01", 37000], ["2021-06-01", 41000]] as const)
      await sql`insert into pii.finance_bill (tenant_id, vendor, kind, billed_on, due_on, for_month, amount, business, entity_id, entered_by)
        select tenant_id, ${VENDOR}, 'Rent', ${month}::date, ${month}::date, ${month}::date, ${amount}, 'school', ${id}::uuid, staff_id from pii.staff where email = ${OWNER.email}`;
  });
  test.afterAll(async () => {
    // a bill is never deleted: the made-up ones go with their keeper asleep, in the test database only
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from pii.finance_bill where vendor = ${VENDOR}`;
      await tx`delete from pii.finance_vendor where name = ${VENDOR}`;
      await tx`delete from pii.legal_entity where name = ${ENTITY}`;
    });
    await forgetPerson(sql, OWNER.email);
    await sql.end();
  });

  test("4. an owner opens rent, its earlier months, and a quarter of it", async ({ browser }) => {
    const page = await as(browser, OWNER.email);
    await page.goto("/setup/finance/out?month=2021-06");
    await expect(page.getByRole("row").filter({ hasText: "Rent" })).toContainText("₹41,000");
    await page.getByRole("link", { name: "Rent", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Rent · Jun 2021");
    await page.getByRole("link", { name: /^May 2021: ₹37,000/ }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Rent · May 2021");
    await expect(page.getByRole("row").filter({ hasText: VENDOR })).toContainText("₹37,000");
    await page.getByRole("link", { name: "Quarters", exact: true }).click();
    await page.getByRole("link", { name: /^Apr to Jun 2021: ₹78,000/ }).click();
    await expect(page.getByRole("row").filter({ hasText: VENDOR })).toHaveCount(2);
    // the same quarter on the profit and loss: rent comes off after gross profit, and no pay was closed
    await page.goto("/setup/finance/profit?month=2021-06&span=quarter");
    await expect(page.getByRole("row").filter({ hasText: "EBITDA" })).toContainText("−₹78,000");
    await expect(page.getByRole("list", { name: "Before you read these figures" })).toContainText("Salaries are missing for Apr to Jun 2021");
    await page.getByRole("combobox", { name: "Another month, quarter or year" }).selectOption({ index: 0 });
    await page.waitForURL((u) => u.searchParams.get("month") !== "2021-06" && !u.searchParams.has("span"));
    await page.context().close();
  });

  test("5. the coordinator is told it is not theirs", async ({ browser }) => {
    const page = await as(browser, TEST_STAFF.email);
    await page.goto("/setup/finance/out?month=2021-06");
    await expect(page.getByText("₹41,000")).toHaveCount(0);
    await expect(page.getByRole("table")).toHaveCount(0);
    await page.context().close();
  });
});
