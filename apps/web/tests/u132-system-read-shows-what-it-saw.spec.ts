/**
 * ADR 0132 — the Check table says what the system saw. Nimish, 2026-12-01: an answer the reader had read ("The reader read
 * 24, but …") stood in the table as "nothing", beside its own right answer. A reading held for a person is stored as the
 * empty text with what was read as the guess; the table fell back to the guess only when there was no reading at all.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aClass, aReadPaper } from "./rows";
import { paperScreenOf } from "../lib/queries-assessment-extras";

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
// Not @core: the browser core is at its budget of 120. The nightly suite runs it.
const HOLD = "this child's equal_groups answers were read wrong 2 times in 7; a person checks them";

test("a held answer shows what the reader read; a blank, and one a person called blank, show nothing", async ({ page }) => {
  const kids = await aClass(sql, "U132-READ", "G1", ["Tara"]);
  const [work] = await sql<{ id: string; item_ids: string[] }[]>`
    select id, item_ids from sheet_template where source = 'library' and retired_at is null
      and array_length(item_ids, 1) >= 4 order by code limit 1`;
  const { sheet, results } = await aReadPaper(sql, {
    qr: "CS132B001",
    child: kids.Tara,
    template: work.id,
    items: work.item_ids.slice(0, 4),
    reads: [
      { status: "unreadable", read: "", guess: "24", why: HOLD },
      { status: "unreadable", read: "", guess: "12", why: "under the confidence floor" },
      { status: "needs_teacher", read: "", why: "read as blank; a person checks every blank before it counts" },
      { status: "blank", read: "", guess: "7", why: HOLD, checkedBy: "e2e" },
    ],
  });
  const { href } = (await paperScreenOf({ sheet }, { role: "coordinator", classes: [], subjects: [], id: undefined }))!;
  await page.goto(href);
  // the reading stands in the box a person may type over (S22 C1): what the reader read, and nothing where nothing was read
  const saw = (n: number) => page.locator(`[data-q="${results[n]}"] input[data-reading]`);
  const says = (n: number) => page.locator(`tr[data-q="${results[n]}"] + tr.under [data-sentence]`);
  await expect(saw(0)).toHaveValue("24");
  // and why the reader would not stand behind it is said whole, as text under the row
  await expect(says(0)).toHaveText(`Question 1: The reader read 24, but ${HOLD}.`);
  await expect(says(0)).toBeVisible();
  await expect(saw(1)).toHaveValue("12");
  await expect(says(1)).toBeVisible();
  await expect(saw(2)).toHaveValue("");
  await expect(page.locator(`[data-q="${results[2]}"]`)).toContainText("read as blank");
  await expect(page.locator(`[data-q="${results[2]}"] [data-block=StatusChip]`)).toHaveText("Blank");
  // what a person said stands over what the reader saw, also when they said nothing is written there (a settled row: unfold them)
  await expect(page.locator("[data-ready]")).toBeAttached();
  await page.getByRole("button", { name: "Show them" }).click();
  await expect(saw(3)).toHaveValue("");
  await expect(page.locator(`[data-q="${results[3]}"] [data-block=StatusChip]`)).toHaveText("Blank");
});
