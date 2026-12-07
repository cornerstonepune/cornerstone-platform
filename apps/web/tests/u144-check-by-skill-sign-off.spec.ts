/**
 * U144 — section 4, "By skill, then sign off" (ADR 0138 "Ticket design" D; S22 R1, R2, R5): after the photo and the answers, one section
 * holds what the paper says by skill (open, nothing to press), the signed-off notice, the quiet line on how a signed-off answer is changed,
 * and where the paper leads. The "papers back are signed off" banner shows only once the last paper back is signed off and some are not
 * back. The More-about fold opens under the table, in section 3. Its own papers (class U144-CHK): Ira's and Jai's copies back, Kai's not.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClass, aWorksheet } from "./rows";
import { paperAt } from "./paper-screen";
import { SUMS, SUM_ITEMS, aCopy, open, right, seen, signOff, wrong, type Made } from "./check-page";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1280, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());

const QUIET = "A signed-off answer is changed with ⋯ › Correct this answer on its row: a new line of evidence, the old kept.";
let ira: Made, jai: Made;

test.beforeAll(async ({ browser }) => {
  const kids = await aClass(sql, "U144-CHK", "G2", ["Ira", "Jai", "Kai"]);
  const w = await aWorksheet(sql, { code: "U144-A", title: "U144 paper", date: "2026-12-01", band: "G2", week: "U144-WEEK", items: SUM_ITEMS });
  const all = ["84", "85", "95", "83", "82", "44"];
  // Ira: nothing waits, signed off. Jai: 73 read where 84 is right, so one waits
  ira = await aCopy(sql, browser, { qr: "CSU144I1", child: kids.Ira, on: w, questions: SUMS, wrote: all, reads: SUMS.map((_, i) => (i ? right : seen(1))) });
  await sql`select confirm_results(${kids.Ira}::uuid, 'rows.ts', ${ira.capture}::uuid)`;
  jai = await aCopy(sql, browser, { qr: "CSU144J2", child: kids.Jai, on: w, questions: SUMS, wrote: ["73", ...all.slice(1)], reads: [wrong("73", 1), right, right, right, right, right] });
  // Kai: the copy was given out and is not back
  const [{ tenant_id }] = await sql<{ tenant_id: string }[]>`select tenant_id from sheet_instance where id = ${ira.sheet}`;
  await sql`insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, print_status)
            select ${tenant_id}, 'CSU144K3', ${w.template}, ${kids.Kai}, 'with_teacher' where not exists (select 1 from sheet_instance where qr_code = 'CSU144K3')`;
  await sql`delete from flow_run where flow = 'absent' and request ->> 'qr' = 'CSU144K3'`;
});

const four = (page: Page) => page.getByRole("region", { name: "By skill, then sign off" });
const banner = (page: Page) => page.getByText(/papers back are signed off/);

test("section 4 comes after the photo and the answers: its heading, the lanes open, and where the paper leads", async ({ page }) => {
  await open(page, jai);
  await expect(four(page).getByRole("heading", { level: 2 })).toHaveText("4 · By skill, then sign off");
  // after the photo and the answers, in the page's order
  const after = await page.locator("[data-part=evaluate]").evaluate((el) => {
    const s = document.querySelector('section[aria-label="By skill, then sign off"]');
    return !!s && !!(el.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING) && !el.contains(s);
  });
  expect(after).toBe(true);
  // what the paper says by skill is open: nothing to press to read it
  await expect(four(page).locator("[data-part=by-skill]")).toHaveAttribute("open", "");
  await expect(four(page).locator("[data-lane]").first()).toBeVisible();
  // where the paper leads lives here, not in section 1
  const leads = four(page).locator("[data-part=leads]");
  await expect(leads.getByRole("link", { name: "The assessment" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Paper details" }).locator("[data-part=leads]")).toHaveCount(0);
});

test("a paper not signed off: no quiet line, no banner", async ({ page }) => {
  await open(page, jai);
  await expect(four(page)).not.toContainText(QUIET);
  await expect(banner(page)).toHaveCount(0);
});

test("a signed-off paper that is not the last back: the quiet line in section 4, and no banner", async ({ page }) => {
  await open(page, ira);
  await expect(four(page)).toContainText(QUIET);
  await expect(banner(page)).toHaveCount(0);
  await expect(four(page).locator("[data-part=leads]").getByRole("link", { name: "The next paper to check" })).toBeVisible();
});

test("the More-about fold opens under the table, in section 3", async ({ page }) => {
  await page.goto(`${await paperAt({ sheet: jai.sheet })}?answer=${jai.results[0]}&more=1`);
  await expect(page.locator("[data-ready]")).toBeAttached();
  const fold = page.locator("details", { has: page.locator("summary", { hasText: /^More about question 1/ }) });
  await expect(fold).toHaveCount(1);
  await expect(page.locator("[data-part=evaluate]").locator("details", { has: page.locator("summary", { hasText: /^More about question 1/ }) })).toHaveCount(1);
  await expect(four(page).locator("summary", { hasText: /^More about/ })).toHaveCount(0);
});

test("signing off the last paper back: the notice and the banner of the papers back, both in section 4", async ({ page }) => {
  await open(page, jai);
  await signOff(page).click();
  await expect(four(page)).toContainText("Signed off");
  await expect(four(page)).toContainText("2 of 2 papers back are signed off · 1 not back"); // the count is bold and the rest of the line is beside it, so ask the section
  await expect(four(page).getByRole("button", { name: "Mark 1 away and finish" })).toBeVisible();
});
