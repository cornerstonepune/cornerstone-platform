/**
 * U79 (UI-4b, PR 3) — checking by assessment, where an educator now does it: the Assessments list says what waits in each assessment, the assessment
 * lists its papers in roll order, and finishing a paper offers the next paper of the same assessment (old spec: asm2-checking, goals/asm2_by_topic_and_checking.yaml;
 * Nimish, 26 Oct 2026: "everyone checks the assessment by the last upload that they do").
 *
 * Two assessments of a class of the test's own: Alpha (two children's papers, 3 answers waiting, in five days ago) and Beta
 * (one paper, a wrong and a blank held for a person, in yesterday); no answer the engine was sure of, so no spot-check.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { openPaper, paperAt } from "./paper-screen";
import { aClass, aReadPaper, aWorksheet } from "./rows";

test.use({ viewport: { width: 1440, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "U79-CHK";
const HELD = {
  wrong: "read as a wrong answer; a person checks every wrong answer before it counts",
  blank: "read as blank; a person checks every blank before it counts",
};
let alpha: { asha: string[]; bina: string[] };
let beta: string[];

test.beforeAll(async () => {
  const kids = await aClass(sql, SECTION, "G2", ["Asha", "Bina", "Chetan"]);
  const sums = ["46 + 38", "57 + 28", "68 + 27"];
  const sheet = (code: string, title: string) =>
    aWorksheet(sql, {
      code,
      title,
      date: "2026-10-20",
      band: "G2",
      week: `${code}-WEEK`,
      items: sums.map((expr, i) => ({ n: i + 1, page: 1, expr, question: expr })),
    });
  const [a, b] = [await sheet("U79-A", "U79 Alpha"), await sheet("U79-B", "U79 Beta")];
  const wait = (read: string) => ({ status: "needs_teacher", read, why: "the reader was not sure", guess: read });
  const asha = await aReadPaper(sql, { qr: "CSU79C01", child: kids.Asha, template: a.template, items: a.items, reads: [wait("84"), wait("85")] });
  const bina = await aReadPaper(sql, { qr: "CSU79C02", child: kids.Bina, template: a.template, items: a.items, reads: [wait("84")] });
  const chetan = await aReadPaper(sql, {
    qr: "CSU79C03",
    child: kids.Chetan,
    template: b.template,
    items: b.items,
    reads: [
      { status: "needs_teacher", read: "73", why: HELD.wrong, guess: "73" },
      { status: "needs_teacher", why: HELD.blank },
    ],
  });
  alpha = { asha: asha.results, bina: bina.results };
  beta = chetan.results;
  await sql`update capture set created_at = now() - interval '5 days' where id in (${asha.capture}, ${bina.capture})`;
  await sql`update capture set created_at = now() - interval '1 day' where id = ${chetan.capture}`;
});
test.afterAll(async () => sql.end());


// why an answer waits, on its row of the paper's table (S22 C1; ADR 0138 B): the tag under its Result, the sentence whole in the tag's title
// and said to a screen reader
const why = (page: Page, id: string) => page.locator(`tr[data-q="${id}"] [data-why]`);
const focused = (page: Page) => page.locator('tr[data-q][aria-current="true"] [data-says]');

test("the list says, for each assessment of the class, how many answers wait for a person", async ({ page }) => {
  await page.goto(`/children/assessments?class=${SECTION}&view=table`);
  const rows = page.locator("tr[data-assessment]");
  await expect(rows).toHaveCount(2);
  const alpha = rows.filter({ hasText: "U79 Alpha" });
  const beta = rows.filter({ hasText: "U79 Beta" });
  await expect(alpha.locator("[data-assessment-next]")).toHaveText("Check 3 answers");
  await expect(beta.locator("[data-assessment-next]")).toHaveText("Check 2 answers");
});

test("an assessment opens into its papers in roll order, and finishing a paper offers the next paper of the same assessment", async ({ page }) => {
  await page.goto(`/children/assessments?class=${SECTION}&view=table`);
  await page.locator("tr[data-assessment]", { hasText: "U79 Alpha" }).locator("a[data-assessment-row]").click();
  const copies = page.getByRole("table").filter({ hasText: "Answers to judge" });
  await expect(copies.locator("tr", { has: page.locator('td[data-label="Child"]', { hasText: /Roll 1$/ }) })).toContainText("Check this paper");
  await expect(copies.locator("tr", { has: page.locator('td[data-label="Child"]', { hasText: /Roll 2$/ }) })).toContainText("Check this paper");
  await openPaper(page, SECTION, "1", "U79-A-WEEK");
  // Asha's two answers: the reader was not sure of either, and neither needs a press of its own (ADR 0160); each is shown as the system read it
  await expect(page.locator("[data-ready]")).toBeAttached();
  for (const [i, read] of [[0, "84"], [1, "85"]] as const) {
    await expect(page.locator(`tr[data-q="${alpha.asha[i]}"] [data-system-read]`)).toHaveText(read);
    await expect(page.locator(`tr[data-q="${alpha.asha[i]}"] input[data-fix]`)).toHaveValue("");
  }
  // her paper is ready: the one button keeps both readings and signs it off in the person's name, and opens the next paper of the same
  // assessment, Bina's
  await page.getByRole("button", { name: "Sign off and open the next child" }).click();
  await expect(page).toHaveURL(/\/2$/);
  expect([...(await sql`select human_read, by from read_correction where item_result_id = any(${alpha.asha}) order by human_read`)]).toEqual([
    { human_read: "84", by: "e2e@cornerstone.test" }, { human_read: "85", by: "e2e@cornerstone.test" },
  ]);
  expect([...(await sql`select state, confirmed_by from item_result where id = any(${alpha.asha})`)]).toEqual(Array(2).fill({ state: "confirmed", confirmed_by: "e2e@cornerstone.test" }));
  await expect(page.getByRole("heading", { name: "Check the answers" })).toBeVisible();
  // whose paper it is: the panel's own title is read by a screen reader, under the page's (ADR 0279)
  await expect(page.getByRole("heading", { name: /Roll 2\)?'s paper$/ })).toBeAttached();
});

test("the three signals stay three on the paper: a wrong and a blank the engine held are said apart", async ({ page }) => {
  // the paper screen with one answer in view, as the coordinator is sent to it
  const at = async (id: string) => `${(await paperAt({ result: id }))}?answer=${id}#a-${id}`;
  await page.goto(await at(beta[0]));
  await expect(why(page, beta[0])).toHaveText("Read as wrong");
  await expect(focused(page)).toContainText("a wrong answer. Every wrong answer is checked by a person before it counts.");
  await expect(why(page, beta[0])).toHaveAttribute("title", /a wrong answer\. Every wrong answer is checked by a person before it counts\.$/);
  await expect(page.locator(`tr[data-q="${beta[0]}"] [data-chip]`)).toHaveText("Wrong");
  await page.goto(await at(beta[1]));
  await expect(why(page, beta[1])).toHaveText("Read as blank");
  await expect(focused(page)).toContainText("The reader found nothing written here. Every blank is checked by a person before it counts.");
  await expect(why(page, beta[1])).toHaveAttribute("title", /The reader found nothing written here\. Every blank is checked by a person before it counts\.$/);
  // a blank is shown as a blank, its Fix reading empty: accepted as shown, it says the child wrote nothing
  await expect(page.locator(`tr[data-q="${beta[1]}"] [data-chip]`)).toHaveText("Blank");
  await expect(page.locator(`tr[data-q="${beta[1]}"] [data-system-read]`)).toHaveText("blank");
  await expect(page.locator(`tr[data-q="${beta[1]}"] input[data-fix]`)).toHaveValue("");
});
