/**
 * U163 hidden — a question left out of the marks at its edges (ADR 0168 points 1, 4, 5; ticket 9b). A left-out answer that waits for a person
 * never holds the paper's sign-off, and is not signed off with it; the word covers a paper read after it, and never another class's copy of the
 * same worksheet; put back, a box counts again (the newest word stands, every word kept); the reader's trust is no mark and keeps every answer;
 * and the database's `paper_assessment` names each paper's assessment by exactly the key the website builds.
 *
 * Its own papers (tests/left-out-rows.ts): class U163-HID on worksheet U163-H, 5a to 5d left out. Hema's 5a is held for a person; Ira's paper
 * is signed off, every box right but 5a, which a person said is blank; Jai's is read only after the word. Kai, in another class, has a copy of the same worksheet.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { sql as site } from "../../lib/db";
import { papersCte, paperList } from "../../lib/queries-papers";
import { checkQueue, paperHeader, readerReport } from "../../lib/queries-read";
import { assessmentHref } from "../../lib/assessment-ui";
import { assessmentKey } from "../../app/(app)/children/assessments/assessment-key";
import { COORDINATOR, FOUR, ME, aLatticeClass, keyOf, standing, word, type Copy, type Lattice } from "../left-out-rows";

// Each test leaves the words as beforeAll wrote them (what it puts back it leaves out again): they run apart, so each says what it found.
test.use({ viewport: { width: 1440, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());

const SECTION = "U163-HID";
let L: Lattice, key: string, hema: Copy, ira: Copy;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  L = await aLatticeClass(sql, SECTION, "U163-H", ["Hema", "Ira", "Jai"]);
  hema = await L.copy("Hema", "CSU163H1", ["R", "R", "R", "R", "H", "R", "R", "R", "R"]);
  ira = await L.copy("Ira", "CSU163I2", ["R", "R", "R", "R", "B", "R", "R", "R", "R"]);
  await sql`select confirm_results(${ira.child}::uuid, ${ME}, ${ira.capture}::uuid)`;
  key = await keyOf(SECTION);
  await word(sql, key, L.items[4], FOUR);
});

const copyOf = async (c: { sheet: string }) => (await paperList({ class: SECTION }, ME, COORDINATOR, "roll")).rows.find((p) => p.id === c.sheet)!;

test("a left-out answer that waits never holds the sign-off: Hema's paper is signed off, and her 5a stays unsigned with no evidence", async ({ page }) => {
  await page.goto(assessmentHref(key));
  const sign = page.locator('section[aria-label$=" copies"] tbody tr').filter({ hasText: "Hema" }).getByRole("button", { name: "Sign it off" });
  await expect(sign).toBeVisible({ timeout: 10_000 });
  await sign.click();
  await expect.poll(async () => (await standing(sql, hema)).filter((r) => r.state === "confirmed").length, { timeout: 20_000 }).toBe(8);
  const now = await standing(sql, hema);
  // 5a: never settled, so never signed off, and no evidence of the skill; it waits again only if it is put back
  expect(now[4]).toMatchObject({ state: "candidate", evidence: 0 });
  // every other answer is signed off with evidence, the left-out boxes that were settled too (sign-off is unchanged: rule 4)
  for (const i of [0, 1, 2, 3, 5, 6, 7, 8]) expect(now[i], `answer ${i + 1}`).toMatchObject({ state: "confirmed", evidence: 1 });
  // and the paper is signed off: nothing on it is left for anyone
  expect(await copyOf(hema)).toMatchObject({ stage: "signed off", right: 5, scored: 5, waiting: 0 });
  expect(await paperHeader(hema.sheet, ME)).toMatchObject({ n_candidate: 0, n_flagged: 0, n_waiting: 0, n_left_out: 4 });
});

test("the word covers a copy of the assessment read after it, and never another class's copy of the same worksheet", async () => {
  // Jai's copy comes in after the educator's word: its boxes 5a to 5d are left out all the same
  const jai = await L.copy("Jai", "CSU163J3", ["R", "R", "R", "R", "B", "B", "W", "B", "R"]);
  expect(await paperHeader(jai.sheet, ME)).toMatchObject({ n_results: 9, n_right: 5, n_scored: 5, n_left_out: 4, n_waiting: 0 });
  expect(await copyOf(jai)).toMatchObject({ stage: "checked", right: 5, scored: 5, blank: 0 });
  // Kai's class sat the same worksheet: another assessment, which nobody has left anything out of
  const other = await aLatticeClass(sql, "U163-HID2", "U163-H", ["Kai"]);
  const kai = await other.copy("Kai", "CSU163K1", ["R", "R", "R", "R", "B", "B", "W", "B", "R"]);
  expect(await keyOf("U163-HID2")).not.toBe(key);
  expect(await paperHeader(kai.sheet, ME)).toMatchObject({ n_results: 9, n_right: 5, n_scored: 9, n_left_out: 0 });
});

test("put back, a box counts again: the newest word on it stands, and every word is kept", async () => {
  expect(await copyOf(ira)).toMatchObject({ right: 5, scored: 5 });
  await word(sql, key, L.items[4], ["s4"], "put_back");
  expect(await copyOf(ira)).toMatchObject({ right: 6, scored: 6 });
  expect(await paperHeader(ira.sheet, ME)).toMatchObject({ n_right: 6, n_scored: 6, n_left_out: 3 });
  await word(sql, key, L.items[4], ["s4"]);
  expect(await copyOf(ira)).toMatchObject({ right: 5, scored: 5 });
  const said = await sql<{ op: string }[]>`
    select op from change_log where table_name = 'assessment' and row_id = ${key} and after ->> 'rid' = 's4' order by at desc, id desc`;
  expect(said.slice(0, 3).map((r) => r.op)).toEqual(["leave_out", "put_back", "leave_out"]);
});

test("the reader's trust is no mark: a left-out answer is still a checked answer, and leaving out or putting back moves none of its numbers", async () => {
  // Ira's 5a: a person said it is blank, and it is left out; it is still one of the reader's checked answers
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from answer_checked where item_result_id = ${ira.results[4]}`;
  expect(n).toBe(1);
  const before = await readerReport();
  await word(sql, key, L.items[4], FOUR, "put_back");
  try {
    expect(await readerReport()).toEqual(before);
  } finally {
    await word(sql, key, L.items[4], FOUR);
  }
  expect(await readerReport()).toEqual(before);
});

test("paper_assessment names every paper's assessment by the very key the website builds: the papers list's and the check queue's", async () => {
  const papers = await site<{ id: string; kind: string; section: string | null; week: string | null; set: string | null }[]>`
    with ${papersCte()} select id::text, kind, section, week, set_key as set from papers`;
  expect(papers.length).toBeGreaterThanOrEqual(2);
  const view = new Map((await sql<{ id: string; key: string }[]>`select sheet_instance_id::text as id, assessment_key as key from paper_assessment`).map((r) => [r.id, r.key]));
  const differ = papers.filter((p) => view.get(p.id) !== assessmentKey(p)).map((p) => ({ paper: p.id, site: assessmentKey(p), view: view.get(p.id) }));
  expect(differ).toEqual([]);
  // the check queue builds the same key for itself (its `assessment`)
  const queue = await checkQueue(COORDINATOR);
  expect(queue.filter((q) => view.get(q.paper_id) !== q.assessment).map((q) => q.paper_id)).toEqual([]);
  // and this spec's own papers are one assessment
  expect(view.get(hema.sheet)).toBe(key);
  expect(view.get(ira.sheet)).toBe(key);
});
