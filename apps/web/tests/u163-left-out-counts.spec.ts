/**
 * U163 — a question left out of an assessment's marks is left out of every mark and count the website shows (ADR 0168, S22 R9; ticket 9b).
 * Nimish, 7 Dec 2026: "there should be an option also for a question to be not considered in the final marking" (the lattice boxes 5a to 5d,
 * left blank because the format confused the children, while the product 5e is right). The child's mark, the paper's counts and stage, the
 * assessment's score, the child's page and peek, the question bank's outcomes, the mistakes named on the week note and the child's own: each
 * leaves the left-out answers out, and each answer the Check page reads says whether it is left out, by whom, when and why.
 *
 * The papers are the test's own (tests/left-out-rows.ts): a class of three on one worksheet, four sums and a lattice of five boxes; an educator
 * leaves 5a to 5d out for the whole assessment (the change_log rows the engine writes, written here as rows). Nine answers a copy, five count.
 *   Asha  signed off: the sums right; 5a to 5c blank, 5d wrong (a named mistake); 5e right. 5 of 9 counted, 5 of 5 now.
 *   Bina  signed off: sum 1 wrong (another named mistake), the rest right; 5a, 5b right, 5c wrong (the first mistake), 5d blank; 5e right. 4 of 5.
 *   Chitra not signed off: everything right but 5a, read as blank and held for a person. It no longer waits: the paper is ready to sign off.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { assessmentList, paperList } from "../lib/queries-papers";
import { paperAnswers, paperHeader, type CaptureAnswer } from "../lib/queries-read";
import { childTable } from "../lib/queries-children";
import { historyOf } from "../lib/children-peek";
import { outcomesOf } from "../lib/question-review";
import { weekNote } from "../lib/queries-week-note";
import { misconceptionNames } from "../lib/queries";
import { assessmentHref } from "../lib/assessment-ui";
import { BOXES, COORDINATOR, FOUR, ME, ON_A_SUM, ON_LEFT_OUT, WORDS, aLatticeClass, keyOf, word, type Copy, type Lattice } from "./left-out-rows";

// Each test reads what beforeAll wrote and writes nothing: they run apart, so each says what it found.
test.use({ viewport: { width: 1440, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());

const SECTION = "U163-OUT";
const SCOPE = { classes: [SECTION], note: null };
let L: Lattice, key: string, asha: Copy, bina: Copy, chitra: Copy;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  L = await aLatticeClass(sql, SECTION, "U163-L", ["Asha", "Bina", "Chitra"]);
  asha = await L.copy("Asha", "CSU163A1", ["R", "R", "R", "R", "B", "B", "B", `W:${ON_LEFT_OUT}`, "R"]);
  bina = await L.copy("Bina", "CSU163B2", [`W:${ON_A_SUM}`, "R", "R", "R", "R", "R", `W:${ON_LEFT_OUT}`, "B", "R"]);
  chitra = await L.copy("Chitra", "CSU163C3", ["R", "R", "R", "R", "H", "R", "R", "R", "R"]);
  for (const c of [asha, bina]) await sql`select confirm_results(${c.child}::uuid, ${ME}, ${c.capture}::uuid)`;
  key = await keyOf(SECTION);
  await word(sql, key, L.items[4], FOUR);
});

type Told = {
  left_out: { label: string; why: string; words: string; by: string | null; staff_id: string | null; at: string } | null;
  sisters: string[];
};
const row = (page: Page, name: string) => page.locator('section[aria-label$=" copies"] tbody tr').filter({ hasText: name });

test("a child's mark leaves the left-out boxes out: on the assessment's page Asha has 5 of 5, Bina 4 of 5, and Chitra's paper waits only to be signed off", async ({ page }) => {
  await page.goto(assessmentHref(key));
  await expect(row(page, "Asha").locator('td[data-label="Score"]')).toHaveText("5 of 5");
  await expect(row(page, "Bina").locator('td[data-label="Score"]')).toHaveText("4 of 5");
  await expect(row(page, "Chitra").locator('td[data-label="Score"]')).toHaveText("5 of 5");
  // 5a was held for a person, and it is left out: nothing on the paper waits, so it is the paper's sign-off that is next
  await expect(row(page, "Chitra").getByRole("button", { name: "Sign it off" })).toBeVisible();
  await expect(page.getByText("To sign off. Sign off 1 paper.")).toBeVisible();
});

test("the papers list counts each copy without its left-out answers: right, scored, blank, waiting and the stage", async () => {
  const { rows } = await paperList({ class: SECTION }, ME, COORDINATOR, "roll");
  const of = (c: Copy) => rows.find((p) => p.id === c.sheet)!;
  expect(of(asha)).toMatchObject({ stage: "signed off", right: 5, scored: 5, blank: 0, waiting: 0 });
  expect(of(bina)).toMatchObject({ stage: "signed off", right: 4, scored: 5, blank: 0, waiting: 0 });
  // Chitra's 5a waited for a person; left out, it holds nothing: her paper is checked, waiting to be signed off
  expect(of(chitra)).toMatchObject({ stage: "checked", right: 5, scored: 5, blank: 0, waiting: 0 });
});

test("the assessment's score is 14 of 15 right across its three papers, with 12 answers left out and none waiting", async () => {
  const { rows } = await assessmentList({ class: SECTION }, COORDINATOR);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ right: 14, scored: 15, waiting: 0, left_out: 12, unread: 0 });
  expect(rows[0].by).toMatchObject({ checked: 1, "signed off": 2, scanned: 0 });
});

test("a paper's own counts (the Check page's header) leave them out, and say how many were left out", async () => {
  expect(await paperHeader(asha.sheet, ME)).toMatchObject({ n_results: 9, n_right: 5, n_scored: 5, n_candidate: 0, n_flagged: 0, n_waiting: 0, n_left_out: 4 });
  expect(await paperHeader(bina.sheet, ME)).toMatchObject({ n_results: 9, n_right: 4, n_scored: 5, n_candidate: 0, n_waiting: 0, n_left_out: 4 });
  // Chitra's: none of her answers is signed off, and the one held for a person is left out
  expect(await paperHeader(chitra.sheet, ME)).toMatchObject({ n_results: 9, n_right: 5, n_scored: 5, n_candidate: 5, n_flagged: 0, n_waiting: 0, n_left_out: 4 });
});

test("each answer says whether it is left out, by whom, when and why, and names its question's other boxes", async () => {
  // what each answer gains (CaptureAnswer): read through this shape, so the website builds while it lacks them
  const answers = (await paperAnswers(chitra.sheet)) as (CaptureAnswer & Told)[];
  expect(answers).toHaveLength(9);
  const [staff] = await sql<{ id: string }[]>`select staff_id::text as id from pii.staff where email = ${ME}`;
  const of = (id: string) => answers.find((a) => a.id === id)!;
  for (const [i, rid] of FOUR.entries()) {
    const a = of(chitra.results[4 + i]);
    expect(a.left_out, `5${"abcd"[i]}`).toMatchObject({ label: `5${"abcd"[i]}`, why: "format", words: WORDS, by: ME, staff_id: staff.id });
    expect(String(a.left_out!.at)).toMatch(/^\d{4}-\d{2}-\d{2}/);
    // the item's other boxes, never its answer box: the dialog offers them to leave out with it
    expect([...a.sisters].sort(), `5${"abcd"[i]}`).toEqual(FOUR.filter((x) => x !== rid));
  }
  // 5e, the question's answer, counts; its other boxes are the four
  expect(of(chitra.results[8]).left_out).toBeNull();
  expect([...of(chitra.results[8]).sisters].sort()).toEqual(FOUR);
  // a sum is one box: nothing left out, no other box
  for (const id of chitra.results.slice(0, 4)) expect(of(id)).toMatchObject({ left_out: null, sisters: [] });
  // the answers themselves stay as written, read and marked
  expect(answers.map((a) => a.status)).toEqual(["correct", "correct", "correct", "correct", "needs_teacher", "correct", "correct", "correct", "correct"]);
  expect(BOXES).toContain("ans");
});

test("the child's page and peek: the children's table says 5 of 5 and 4 of 5 right and nothing waiting, the timeline line counts only what counts", async () => {
  const rows = await childTable(ME, null, SCOPE);
  const of = (c: Copy) => rows.find((r) => r.id === c.child)!;
  expect(of(asha)).toMatchObject({ last_score: "5 of 5 right", waiting: 0 });
  expect(of(bina)).toMatchObject({ last_score: "4 of 5 right", waiting: 0 });
  expect(of(chitra).waiting).toBe(0);
  // the peek's line for a paper: right, wrong, wrong with working, blank (three signals, never collapsed)
  const line = async (c: Copy, qr: string) => {
    const e = (await historyOf(c.child)).find((x) => x.title === `Paper, sheet ${qr}`)!;
    const [, right, wrong, working, blank] = e.line.match(/^(\d+) right, (\d+) wrong, (\d+) wrong with working, (\d+) blank/)!.map(Number);
    return { right, wrong: wrong + working, blank };
  };
  expect(await line(asha, "CSU163A1")).toEqual({ right: 5, wrong: 0, blank: 0 });
  expect(await line(bina, "CSU163B2")).toEqual({ right: 4, wrong: 1, blank: 0 });
});

test("the question bank's outcomes of the lattice count only its answer box: no wrong, no blank, no mistake named", async () => {
  const [{ item_key }] = await sql<{ item_key: string }[]>`select item_key from item where id = ${L.items[4]}`;
  // every confirmed answer to 5e is right (a run again adds its own copies, so the count is read from the rows)
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from item_result where item_id = ${L.items[4]} and rid = 'ans' and state = 'confirmed'`;
  expect(n).toBeGreaterThanOrEqual(2);
  expect(await outcomesOf(item_key)).toEqual({ right: n, wrong: 0, wrongWithWorking: 0, blank: 0, topCode: null, topTimes: 0 });
});

test("the mistakes named: the week note's is the one on a sum that counts, and a child's own leave out a mistake made only on boxes left out", async () => {
  const [{ name }] = await sql<{ name: string }[]>`select min(name) as name from misconception where code = ${ON_A_SUM}`;
  // the mistake on 5c and 5d was seen in two children's papers, the one on sum 1 in one: only the second counts
  expect((await weekNote(SCOPE, "NUM")).mistake).toMatchObject({ name, children: 1 });
  const named = (names: Record<string, string>, code: string) => Object.keys(names).some((k) => k === code || k.startsWith(`${code}@`) || k.startsWith(`${code}|`));
  // Asha's one mistake was on 5d, left out: her page names none of it. Bina's sum 1 still counts.
  expect(named(await misconceptionNames(asha.child), ON_LEFT_OUT)).toBe(false);
  expect(named(await misconceptionNames(bina.child), ON_A_SUM)).toBe(true);
  expect(named(await misconceptionNames(bina.child), ON_LEFT_OUT)).toBe(false);
});
