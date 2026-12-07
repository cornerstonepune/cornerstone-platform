import { expect, type Page } from "@playwright/test";
import { paperScreenOf } from "../lib/queries-assessment-extras";

/** Open one child's paper on the paper screen the way an educator does: from the assessments list for a class, through the assessment, to the
 *  copy with a link to check it. (An old spec went by the paper's id; the paper screen is addressed by the class, week, skill and Sr. No.) */
export async function openPaper(page: Page, section: string, roll: string, week?: string) {
  await page.goto(`/children/assessments?class=${encodeURIComponent(section)}&view=table${week ? `&week=${encodeURIComponent(week)}` : ""}`);
  await page.locator("a[data-assessment-row]").first().click();
  // the Child column says "<name> · Roll n", or "Roll n" with no name (copy-columns.tsx, since PR 961; it was Sr. No.)
  const copy = page.locator("tr", { has: page.locator('td[data-label="Child"]', { hasText: new RegExp(`Roll ${roll}$`) }) }).locator("[data-check-paper]");
  await expect(copy).toHaveCount(1);
  await copy.click();
  await expect(page.getByRole("heading", { name: "Check the answers" })).toBeVisible();
}

/** More about the answer whose question reads like this (its right answer, its mistake, whose page), unfolded under the paper's table
 *  (S22 C7: these are off the checking path), reached by clicking. */
export async function openAnswer(page: Page, text: string | RegExp) {
  const table = page.getByRole("table", { name: "The answers on this paper" });
  await expect(page.locator("[data-ready]")).toBeAttached();
  const row = table.locator("tr[data-q]").filter({ hasText: text }).first();
  const id = (await row.getAttribute("data-q"))!;
  // as an educator reaches it: the answer's row (unfolded, where the system settled it), then the one quiet link under the table
  if (!(await row.isVisible())) await table.getByRole("button", { name: "Show them" }).click();
  await row.locator("td").first().click();
  await expect(row).toHaveAttribute("aria-current", "true");
  await page.getByRole("link", { name: /^A right answer is wrong, or a page is another child/ }).click();
  await expect(page).toHaveURL(new RegExp(`answer=${id}&more=1`));
  const panel = page.getByRole("region", { name: "More about this answer" });
  await expect(panel).toHaveAttribute("id", `more-${id}`);
  return panel;
}

/** The screen a home or chosen paper opens on when it is made (its address is the assessment, class, week and Sr. No.), and the code of the child's newest paper. */
export const PAPER_SCREEN = /\/children\/assessments\/[^/]+\/\d+$/;
export async function landedOn(page: Page, sql: import("postgres").Sql, child: string): Promise<string> {
  await expect(page).toHaveURL(PAPER_SCREEN);
  const [r] = await sql<{ qr: string }[]>`select qr_code as qr from sheet_instance where child_id = ${child}::uuid and print_status <> 'void' order by created_at desc limit 1`;
  return r.qr;
}

const COORDINATOR = { role: "coordinator", classes: [], subjects: [], id: undefined };

/** The address of a copy's paper screen (by its sheet, its paper code or one of its answers), as the coordinator sees it: the address the
 *  site draws (lib/queries-assessment-extras.ts `paperScreenOf`). Fails the test when the copy has none. */
export async function paperAt(by: { sheet?: string; qr?: string; result?: string }): Promise<string> {
  const at = await paperScreenOf(by, COORDINATOR);
  expect(at, `a paper screen for ${JSON.stringify(by)}`).toBeTruthy();
  return at!.href;
}

/** The paper screen with one answer in view, as a row of What needs doing opens it. */
export const answerAt = async (answer: string) => `${await paperAt({ result: answer })}?answer=${answer}#a-${answer}`;
