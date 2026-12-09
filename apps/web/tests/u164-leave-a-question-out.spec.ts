/**
 * U164 — on the Check page an educator leaves a question out of the marks, once, for every child's paper of the assessment, and puts it back
 * (ADR 0168, drawing S22 R9a and R9b; ticket 9c). Nimish, 7 Dec 2026: "there should be an option also for a question to be not considered in
 * the final marking" (the lattice boxes 5a to 5d, left blank because the format confused the children, while the product 5e is right).
 * ⋯ on a row offers "Leave question 5a out of the marks…"; one dialog asks why and offers the question's other boxes; after it every child's
 * paper of the assessment shows those rows greyed, saying who, when and why, with Put back; the summary, the mark and By skill leave them out.
 * Put back is one press and brings back that box alone. (Who may do it: the hidden twin.)
 *
 * The papers are the test's own (tests/left-out-rows.ts): a worksheet of four sums and a lattice of five boxes (5a to 5d, then its answer 5e).
 *   U164-OUT, from which the leave-out is made through the page:
 *     Asha   signed off: sums right, right, wrong, blank; 5a to 5d blank; 5e right.
 *     Bina   signed off: everything right but 5c (wrong) and 5d (blank).
 *     Chitra not signed off: as Asha, except 5a, read as blank and held for a person, and 5b to 5d right.
 *   U164-BACK, its 5a to 5d already left out (the change_log rows the engine writes, as rows): Dana signed off, Esha not.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { open, signOff } from "./check-page";
import { FOUR, WORDS, aLatticeClass, keyOf, word, type Copy, type Lattice } from "./left-out-rows";

test.use({ viewport: { width: 1280, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());

let out: Lattice, outKey: string, asha: Copy, bina: Copy, chitra: Copy;
let back: Lattice, backKey: string, dana: Copy, esha: Copy;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  out = await aLatticeClass(sql, "U164-OUT", "U164-L", ["Asha", "Bina", "Chitra"]);
  asha = await out.copy("Asha", "CSU164A1", ["R", "R", "W", "B", "B", "B", "B", "B", "R"]);
  bina = await out.copy("Bina", "CSU164B2", ["R", "R", "R", "R", "R", "R", "W", "B", "R"]);
  chitra = await out.copy("Chitra", "CSU164C3", ["R", "R", "W", "B", "H", "R", "R", "R", "R"]);
  for (const c of [asha, bina]) await sql`select confirm_results(${c.child}::uuid, 'u164', ${c.capture}::uuid)`;
  outKey = await keyOf("U164-OUT");
  // a run again starts with nothing of this assessment left out
  await word(sql, outKey, out.items[4], ["s1", ...FOUR.slice(1), "ans"], "put_back");

  back = await aLatticeClass(sql, "U164-BACK", "U164-B", ["Dana", "Esha"]);
  dana = await back.copy("Dana", "CSU164D1", ["R", "R", "W", "B", "B", "B", "B", "B", "R"]);
  esha = await back.copy("Esha", "CSU164E2", ["R", "R", "R", "R", "H", "R", "R", "R", "R"]);
  await sql`select confirm_results(${dana.child}::uuid, 'u164', ${dana.capture}::uuid)`;
  backKey = await keyOf("U164-BACK");
  await word(sql, backKey, back.items[4], FOUR);
});

const LABELS = ["5a", "5b", "5c", "5d"];
/** The answers' table row of a question, found by its ⋯ (every row has one). */
const rowOf = (page: Page, label: string) =>
  page.getByRole("row").filter({ has: page.getByLabel(`More for question ${label}`, { exact: true }) });
/** What a left-out row says under its Result, in full: who, when, why, and Put back. */
const BY = /By End-to-end test, \d{1,2} [A-Z][a-z]{2,3}: the format confused the children\.\s*Put back/i;
const summary = (page: Page) => page.getByText(/^\d+ read: /);
const four = (page: Page) => page.getByRole("region", { name: "By skill, then sign off" });
const outNow = async (key: string) =>
  (await sql<{ rid: string }[]>`select rid from question_left_out where assessment_key = ${key} order by rid`).map((r) => r.rid);
async function theDialog(page: Page, label: string) {
  const more = page.getByLabel(`More for question ${label}`, { exact: true });
  await expect(more, `⋯ on ${label}'s row`).toBeVisible();
  await more.click();
  await page.getByText(`Leave question ${label} out of the marks…`).click();
  const dialog = page.getByRole("dialog", { name: `Leave question ${label} out of the marks?` });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("the dialog says it is for every child's paper, asks why, and offers the question's other boxes; Something else needs words", async ({ page }) => {
  await open(page, chitra);
  const dialog = await theDialog(page, "5a");
  await expect(dialog).toContainText(
    /For every child’s paper in .+ \(3 children\), not only this one\. Their answers are kept\. Each child’s mark and the skill’s count leave 5a out\. You can put it back\./,
  );
  const why = dialog.getByRole("combobox", { name: "Why" });
  await expect(why.getByRole("option")).toHaveText([WORDS, "A printing mistake", "Not taught yet", "Something else (say what)"]);
  // the other boxes of question 5, ticked; never its answer box 5e
  const also = dialog.getByRole("checkbox", { name: /^5b, 5c, 5d \(the other (lattice )?boxes of question 5\)$/ });
  await expect(also).toBeChecked();
  await expect(dialog.getByRole("checkbox")).toHaveCount(1);
  await expect(dialog.getByRole("button", { name: "Leave out 4 questions" })).toBeEnabled();
  await also.uncheck();
  await expect(dialog.getByRole("button", { name: "Leave out question 5a" })).toBeEnabled();
  await also.check();
  // "Something else" with no words keeps the button off
  await why.selectOption("Something else (say what)");
  const leave = dialog.getByRole("button", { name: "Leave out 4 questions" });
  await expect(leave).toBeDisabled();
  await dialog.getByRole("textbox", { name: "Say why" }).fill("The grid was printed too small");
  await expect(leave).toBeEnabled();
  await dialog.getByRole("textbox", { name: "Say why" }).fill("");
  await expect(leave).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  expect(await outNow(outKey), "Cancel leaves nothing out").toEqual([]);
});

test("5a left out with 5b to 5d from one child's paper: every child's paper shows the four rows left out, and the counts, the mark and By skill leave them out", async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, chitra);
  const dialog = await theDialog(page, "5a");
  await dialog.getByRole("combobox", { name: "Why" }).selectOption(WORDS);
  await dialog.getByRole("button", { name: "Leave out 4 questions" }).click();
  await expect(dialog).toHaveCount(0);
  for (const c of [chitra, asha, bina]) {
    await open(page, c);
    for (const label of LABELS) {
      await expect(rowOf(page, label), `${c.sheet} ${label}`).toContainText("Left out of the marks");
      await expect(rowOf(page, label), `${c.sheet} ${label}`).toContainText(BY);
      await expect(rowOf(page, label).getByRole("button", { name: "Put back" })).toBeVisible();
    }
    // the question's answer counts
    await expect(rowOf(page, "5e")).not.toContainText("Left out of the marks");
  }
  expect(await outNow(outKey)).toEqual(["s1", "s2", "s3", "s4"]);
  // Asha's, signed off: nine read, five count, all of one skill
  await open(page, asha);
  await expect(summary(page)).toContainText("9 read: 3 right · 1 wrong · 1 blank · 4 left out of the marks");
  await expect(page.getByRole("region", { name: "What this paper says, by skill" })).toContainText(/3 of 5 right · 4 left out \((lattice boxes )?5a–5d\)/);
  // Chitra's: 5a no longer waits; signed off, her mark is 3 of 5
  await open(page, chitra);
  await expect(summary(page)).toContainText("9 read: 3 right · 1 wrong · 1 blank · 4 left out of the marks");
  await signOff(page).click();
  await expect(four(page)).toContainText("3 of 5 right · 1 wrong · 1 blank · 4 left out of the marks.");
  await expect(four(page)).toContainText("The mark is 3 of 5, not 3 of 9: a question left out counts in no mark, no paper’s count and no skill.");
});

test("Put back on 5a brings 5a alone back into the marks, for every child's paper", async ({ page }) => {
  await open(page, dana);
  await expect(rowOf(page, "5a")).toContainText(BY);
  await expect(summary(page)).toContainText("9 read: 3 right · 1 wrong · 1 blank · 4 left out of the marks");
  await rowOf(page, "5a").getByRole("button", { name: "Put back" }).click();
  await expect(rowOf(page, "5a")).not.toContainText("Left out of the marks");
  await expect(summary(page)).toContainText("9 read: 3 right · 1 wrong · 2 blank · 3 left out of the marks");
  for (const label of LABELS.slice(1)) await expect(rowOf(page, label)).toContainText("Left out of the marks");
  expect(await outNow(backKey)).toEqual(["s2", "s3", "s4"]);
  // Esha's paper, not signed off: the same
  await open(page, esha);
  await expect(rowOf(page, "5a")).not.toContainText("Left out of the marks");
  for (const label of LABELS.slice(1)) await expect(rowOf(page, label)).toContainText(BY);
});
