/**
 * U307 (28 Dec 2026): the January evaluations, made and approved by nobody, read "Approved" in the list of assessments, though the engine
 * prints no paper until a person approves it. A paper nobody has approved says its copies wait for approval, and its tick prints nothing.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { waitsFor } from "../lib/assessment-ui";
import { FAKE_FIRST_NAMES } from "./fake-names";
import { aClass } from "./rows";
import { isoWeek } from "../lib/week";

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const SECTION = "U307-WAITS";
const QR = "CS307A01";

test.beforeAll(async () => {
  const [child] = Object.values(await aClass(sql, SECTION, "G2", FAKE_FIRST_NAMES.slice(0, 1)));
  await sql`
    insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, week, section, kind, print_status)
    select t.tenant_id, ${QR}, t.id, ${child}, to_date(${isoWeek()}, 'IYYY-"W"IW'), ${SECTION}, 'evaluation', 'new'
    from sheet_template t where t.source = 'library' and t.retired_at is null and t.band = 'G2'
      and not exists (select 1 from sheet_instance where qr_code = ${QR}) order by t.code limit 1`;
  await sql`update sheet_instance set print_status = 'new', approved_by = null, approved_at = null where qr_code = ${QR}`;
});
test.afterAll(async () => {
  // nothing left waiting on My day for the specs after this one
  await sql`update sheet_instance set print_status = 'printed', approved_by = 'u307', approved_at = now() where qr_code = ${QR}`;
  await sql.end();
});

test("an evaluation nobody has approved says it waits for approval, and its tick prints nothing", async ({ page }) => {
  await page.goto(`/children/assessments?class=${SECTION}&kind=evaluation&status=all`);
  const row = page.getByRole("table", { name: "Every assessment" }).locator("tr[data-assessment]");
  await expect(row).toHaveCount(1);
  await expect(row.locator('td[data-label="Progress"]')).toHaveText("Made · 1 copy to approve");
  await expect(row).not.toContainText("Approved");
  await expect(row.locator(`input[value*="${QR}"]`)).toHaveCount(0);
  // the row leads to the page where it is approved
  await row.locator("[data-assessment-next]").click();
  await expect(page.getByRole("button", { name: "Approve the pack" })).toBeEnabled();
});

test("a class's papers nobody has approved wait for approval, as a home assessment does", () => {
  const by = { made: 3, printed: 0, scanned: 0, checked: 0, "signed off": 0 };
  for (const home of [true, false]) expect(waitsFor({ by, unread: 0, home }, 0).words).toBe("Waits for approval");
});
