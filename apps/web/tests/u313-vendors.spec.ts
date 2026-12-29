/**
 * U313 — the vendor list (ADR 0313; Nimish, 29 Dec 2026: "everything against a unique identifier"). Checks, never layout:
 *   an owner adds a bill, its vendor is on the list with a number; a mistyped GSTIN is refused and a right one is kept with the PAN inside it;
 *   the next bill of that vendor fills in what it is for
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { anOwner } from "./owner";
import { forgetPerson } from "./rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U313${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
const VENDOR = `Made-up Vendor ${TAG}`;
const ENTITY = `Made-up Trust ${TAG}`;

test.beforeAll(async () => {
  await sql`insert into pii.legal_entity (tenant_id, name) select id, ${ENTITY} from tenant where slug = 'cornerstone-pune'`;
});
test.afterAll(async () => {
  await sql.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`delete from pii.finance_bill where vendor = ${VENDOR}`;
    await tx`delete from pii.finance_vendor where name = ${VENDOR}`;
    await tx`delete from pii.legal_entity where name = ${ENTITY}`;
  });
  await forgetPerson(sql, `owner-${TAG.toLowerCase()}@cornerstone.test`);
  await sql.end();
});

test("a bill puts its vendor on the list, and the list knows it next time", async ({ browser }) => {
  const { page } = await anOwner(sql, browser, TAG);
  await page.goto("/setup/finance/bills?month=2031-03");
  await page.locator('[data-add="bill"]').first().click();
  const box = page.getByRole("dialog");
  await box.getByLabel("Vendor or landlord").fill(VENDOR);
  await box.getByLabel("What it is for").selectOption("Food & catering");
  await box.getByLabel(/^Total on the bill/).fill("4321");
  await box.getByLabel("Legal entity on the bill").selectOption({ label: ENTITY });
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await box.getByRole("button", { name: "Yes, add it" }).click();
  await expect(box).toHaveCount(0);

  await page.getByText(/^Vendors \(\d+\)/).click();
  const row = page.getByRole("table", { name: "Vendors" }).getByRole("row").filter({ hasText: VENDOR });
  await expect(row).toContainText(/V\d+/);
  await row.getByRole("button", { name: /^Edit/ }).click();
  const save = async (gstin: string) => {
    await box.getByLabel("GSTIN, if registered").fill(gstin);
    await box.getByRole("button", { name: "Save", exact: true }).click();
    await box.getByRole("button", { name: "Yes, save it" }).click();
  };
  await save("27AAPFU0939F1ZW");
  await expect(box).toContainText(/mistyped/);
  await box.getByRole("button", { name: "Back" }).click();
  await save("27AAPFU0939F1ZV");
  await expect(row).toContainText("AAPFU0939F");

  await page.locator('[data-add="bill"]').first().click();
  await box.getByLabel("Vendor or landlord").fill(VENDOR.toLowerCase());
  await expect(box.getByLabel("What it is for")).toHaveValue("Food & catering");
});
