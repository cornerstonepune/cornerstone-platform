/**
 * U144 hidden — section 4 at its edges (ADR 0138 "Ticket design" D): the four sections' headings in order; on a phone section 4 still comes
 * last with its lanes open; a signed-off paper while another paper back still waits shows no banner, even with copies not back; once every
 * paper back is signed off, any of them shows it; with every copy back and signed off there is no banner at all. Its own papers (U144-HID, U144-ALL).
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClass, aWorksheet } from "../rows";
import { SUMS, SUM_ITEMS, aCopy, open, right, seen, signOff, type Made } from "../check-page";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1280, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());

const QUIET = "A signed-off answer is changed with ⋯ › Correct this answer on its row: a new line of evidence, the old kept.";
let lia: Made, max: Made, oma: Made;

test.beforeAll(async ({ browser }) => {
  const all = ["84", "85", "95", "83", "82", "44"];
  const reads = SUMS.map((_, i) => (i ? right : seen(1)));
  const kids = await aClass(sql, "U144-HID", "G2", ["Lia", "Max", "Ned"]);
  const w = await aWorksheet(sql, { code: "U144-H1", title: "U144 hidden paper", date: "2026-12-01", band: "G2", week: "U144-HWEEK", items: SUM_ITEMS });
  lia = await aCopy(sql, browser, { qr: "CSU144L1", child: kids.Lia, on: w, questions: SUMS, wrote: all, reads });
  await sql`select confirm_results(${kids.Lia}::uuid, 'rows.ts', ${lia.capture}::uuid)`;
  max = await aCopy(sql, browser, { qr: "CSU144M2", child: kids.Max, on: w, questions: SUMS, wrote: all, reads });
  const [{ tenant_id }] = await sql<{ tenant_id: string }[]>`select tenant_id from sheet_instance where id = ${lia.sheet}`;
  await sql`insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, print_status)
            select ${tenant_id}, 'CSU144N3', ${w.template}, ${kids.Ned}, 'with_teacher' where not exists (select 1 from sheet_instance where qr_code = 'CSU144N3')`;
  await sql`delete from flow_run where flow = 'absent' and request ->> 'qr' = 'CSU144N3'`;
  // every copy back and signed off
  const one = await aClass(sql, "U144-ALL", "G2", ["Oma"]);
  const v = await aWorksheet(sql, { code: "U144-H2", title: "U144 hidden whole paper", date: "2026-12-01", band: "G2", week: "U144-HWEEK2", items: SUM_ITEMS });
  oma = await aCopy(sql, browser, { qr: "CSU144O1", child: one.Oma, on: v, questions: SUMS, wrote: all, reads });
  await sql`select confirm_results(${one.Oma}::uuid, 'rows.ts', ${oma.capture}::uuid)`;
});

const four = (page: Page) => page.getByRole("region", { name: "By skill, then sign off" });
const banner = (page: Page) => page.getByText(/papers back are signed off/);

test("the four sections' headings, in order", async ({ page }) => {
  await open(page, max);
  await expect(page.locator("[data-part=this-paper] h2")).toHaveText(["1 · Paper details", "2 · The page as photographed", "3 · The answers", "4 · By skill, then sign off"]);
});

test("signed off while another paper back waits: no banner, even with a copy not back", async ({ page }) => {
  await open(page, lia);
  await expect(four(page)).toContainText(QUIET);
  await expect(banner(page)).toHaveCount(0);
});

test("once every paper back is signed off, a signed-off paper shows the banner in section 4", async ({ page }) => {
  await open(page, max);
  await signOff(page).click();
  await expect(four(page)).toContainText("2 of 2 papers back are signed off · 1 not back"); // the count is bold and the rest of the line is beside it, so ask the section
  await open(page, lia);
  await expect(four(page)).toContainText("2 of 2 papers back are signed off · 1 not back"); // the count is bold and the rest of the line is beside it, so ask the section
  await expect(four(page)).toContainText(QUIET);
});

test("every copy back and signed off: no banner, the quiet line", async ({ page }) => {
  await open(page, oma);
  await expect(banner(page)).toHaveCount(0);
  await expect(four(page)).toContainText(QUIET);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("section 4 comes last, its lanes open, and where the paper leads", async ({ page }) => {
    await open(page, lia);
    await expect(page.locator("[data-part=this-paper] h2").last()).toHaveText("4 · By skill, then sign off");
    await expect(four(page).locator("[data-part=by-skill]")).toHaveAttribute("open", "");
    await expect(four(page).locator("[data-part=leads]").getByRole("link", { name: "The assessment" })).toBeVisible();
  });
});
