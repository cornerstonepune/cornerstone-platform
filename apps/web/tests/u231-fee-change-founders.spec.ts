/**
 * U231 — changing a fee away from the plan's is the founders' (Nimish 14 Dec, ADR 0228 amendment): on a family's
 * Fee and instalments tab an owner (who holds "Agreed fees") has Change on a line; the coordinator, who holds Fees,
 * still sees every line but has no Change. Never layout.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aFeeAccount, forgetFees, type FeeRows } from "./fee-rows";
import { anOwner } from "./owner";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U231${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let f: FeeRows;

const tab = () => `/fees?year=2027-28&q=${encodeURIComponent(`Arjun${TAG}`)}&drawer=${f.family}&tab=fee`;

test.beforeAll(async () => {
  f = await aFeeAccount(sql, TAG);
});
test.afterAll(async () => {
  await forgetFees(sql, f);
  await sql.end();
});

test("1. the coordinator sees the lines but cannot change one; an owner can", async ({ page, browser }) => {
  await page.goto(tab());
  await expect(page.getByRole("dialog").getByRole("row").filter({ hasText: "1st instalment" }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Change", exact: true })).toHaveCount(0);
  const { context, page: mine } = await anOwner(sql, browser, TAG);
  await mine.goto(tab());
  await expect(mine.getByRole("button", { name: "Change", exact: true }).first()).toBeVisible();
  await context.close();
});
