/**
 * U230 — Fees shows the families joining that year (ADR 0230). One check, never layout: two families charged for 2027-28,
 * one of whose children joins the school that year (intake "new", as an admitted child is placed); with Joining = New
 * joiners only that family is listed, and the filter is offered on the page.
 * Money is never deleted: each run leaves its tagged families behind; `forgetFees` takes the made-up children out.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aFeeAccount, forgetFees, type FeeRows } from "./fee-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U230${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let joining: FeeRows;
let staying: FeeRows;

test.beforeAll(async () => {
  joining = await aFeeAccount(sql, `${TAG}N`);
  staying = await aFeeAccount(sql, `${TAG}C`);
  await sql`
    update year_programme yp set intake = 'new' from academic_year y
    where y.id = yp.academic_year_id and y.label = '2027-28' and yp.child_id = ${joining.arjun}`;
});
test.afterAll(async () => {
  await forgetFees(sql, joining);
  await forgetFees(sql, staying);
  await sql.end();
});

test("1. New joiners lists only the families with a child joining that year", async ({ page }) => {
  await page.goto(`/fees?year=2027-28&q=${TAG}`);
  await page.getByText("More filters", { exact: true }).click(); // asked once a year, so it waits behind it (ADR 0322 point 8)
  await expect(page.getByLabel("Joining")).toBeVisible();
  await page.goto(`/fees?year=2027-28&joining=new&q=${TAG}`);
  const families = page.getByRole("region", { name: "All families" });
  await expect(families.getByRole("row").filter({ hasText: `Arjun${TAG}N` })).toHaveCount(1);
  await expect(families.getByRole("row").filter({ hasText: `Arjun${TAG}C` })).toHaveCount(0);
});
