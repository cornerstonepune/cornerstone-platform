/**
 * Step 4 — the validation queue (goals/s4-validation-queue.yaml).
 *
 * Nimish, 2026-09-21: "I'm not even able to see what all validations you need from our side to do for
 * the 200-odd questions that need to be validated. Why am I not even seeing that here?" Every answer the
 * engine is unsure of, one at a time, settled in a click — each test puts the answer back afterwards.
 *
 * The papers are the test's own (tests/rows.ts): a class of three read on one worksheet, every kind of answer the queue
 * holds on Asha's first paper, nothing waiting on her second, two waiting on Bina's, and Chitra's for the spot-check
 * alone. They were live's own until 2026-10-01, and nine tests skipped themselves on any database without them
 * (goals/p1-browser-tests-in-ci.yaml).
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClass, aReadPaper, aWorksheet } from "./rows";
import { answerAt, paperAt } from "./paper-screen";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());

// One page since ADR 0137 (S22 C1 to C7; R8, ADR 0160): an answer is checked in its own row of the paper's table. What the system read is
// shown, never typed in; a fix typed in Fix reading says "the child wrote this", B in it says the child wrote nothing, and the engine marks it. The sentence the old panel
// showed is text on the page: under the row, always, where the reader only guessed (`says`); under the Result of every other row that waits,
// read here for the row in focus (`focused`).
const row = (page: Page, answer: string) => page.locator(`tr[data-q="${answer}"]`);
const box = (page: Page, answer: string) => row(page, answer).locator("input[data-fix]");
const read = (page: Page, answer: string) => row(page, answer).locator("[data-system-read]");
const tag = (page: Page, answer: string) => row(page, answer).locator("[data-why]");
const says = (page: Page, answer: string) => page.locator(`tr[data-q="${answer}"] [data-sentence]`);
const focused = (page: Page) => page.locator('tr[data-q][aria-current="true"] [data-says]');
/** The paper screen opened on one answer, as a row of What needs doing opens it: that answer's row is the one in focus. */
async function onPaper(page: Page, answer: string) {
  await page.goto(await answerAt(answer));
  await expect(page.getByRole("heading", { name: "Check the answers" })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`answer=${answer}`));
  await expect(row(page, answer)).toHaveAttribute("aria-current", "true");
  await expect(page.locator("[data-ready]")).toBeAttached(); // the page's scripts have taken it over: the boxes answer
}
/** The answers the page says still wait for the person (the paper's spot-check among them). */
const judging = async (page: Page) => Number(((await page.locator("[data-summary]").innerText()).match(/(\d+) waits? for the educator/) ?? [])[1] ?? 0);

const ME = "e2e@cornerstone.test";
const HELD = { wrong: "read as a wrong answer; a person checks every wrong answer before it counts", blank: "read as blank; a person checks every blank before it counts" };
test.beforeAll(async () => {
  const kids = await aClass(sql, "S4-TEST", "G2", ["Asha", "Bina", "Chitra"]);
  const sums = ["46 + 38", "57 + 28", "68 + 27", "59 + 24", "35 + 47", "26 + 18", "33 + 29", "47 + 45"];
  const w = await aWorksheet(sql, {
    code: "S4-A", title: "S4 paper", date: "2026-09-01", band: "G2", week: "S4-TEST",
    items: [...sums.map((expr, i) => ({ n: i + 1, page: 1, expr, question: expr })), { n: 9, page: 1, kind: "text", rung: "X1", question: "Which place did you regroup?" }],
  });
  const w2 = await aWorksheet(sql, {
    code: "S4-B", title: "S4 second paper", date: "2026-09-02", band: "G2", week: "S4-TEST",
    items: sums.slice(0, 4).map((expr, i) => ({ n: i + 1, page: 1, expr, question: expr })),
  });
  const paper = (qr: string, child: string, reads: Parameters<typeof aReadPaper>[1]["reads"], on = w) =>
    aReadPaper(sql, { qr, child, template: on.template, items: on.items, reads });
  await paper("S4TEST-1", kids.Asha, [
    { status: "unreadable", why: "not sure of the digits", guess: "84" },
    { status: "unreadable", why: "nothing it could read" },
    { status: "unreadable", why: "nothing it could read" },
    { status: "needs_teacher", read: "9 5" },
    { status: "needs_teacher", read: "73", why: HELD.wrong, guess: "73" },
    { status: "needs_teacher", why: HELD.blank },
    { status: "correct", read: "82" },
    { status: "unreadable", why: "3 numbers in the region for 1 answers" },
    { status: "needs_teacher", why: HELD.blank },
  ]);
  await paper("S4TEST-2", kids.Asha, [
    { status: "correct", read: "84", checkedBy: "rows.ts" },
    { status: "correct", read: "85" },
    { status: "wrong", read: "93", checkedBy: "rows.ts" },
    { status: "blank", checkedBy: "rows.ts" },
  ]);
  await paper("S4TEST-5", kids.Asha, [{ status: "needs_teacher", read: "84" }, { status: "correct", read: "85" }], w2);
  await paper("S4TEST-3", kids.Bina, [{ status: "unreadable" }, { status: "needs_teacher", read: "8 5" }]);
  // Settling an answer on a paper's own page signs the whole paper off (`resolve_result`), and a paper signed off has
  // no spot-check left: which of Asha's two kept one depended on an id's md5, and CI drew the one that had none.
  await paper("S4TEST-4", kids.Chitra, [{ status: "correct", read: "84" }, { status: "correct", read: "85" }, { status: "correct", read: "95" }]);
});

const LIVE = sql`from item_result r join capture c on c.id = r.capture_id join item i on i.id = r.item_id
  where c.superseded_by is null and c.path like 'S4TEST-%'`;
const NUMBER = sql`coalesce(i.spec ->> 'answer', i.responses -> 0 ->> 'answer') is not null`;
// A wrong or a blank the engine holds for a person (ADR 0029) is a reading to confirm, not a judgement.
const notHeld = sql`coalesce(r.raw_read::jsonb ->> 'why', '') not like '%a person checks every%'`;

type Row = { id: string; status: string; state: string; misconception_codes: string[]; working_shown: string };
const keep = async (id: string) =>
  (await sql<Row[]>`select id, status, state, misconception_codes, working_shown from item_result where id = ${id}`)[0];
async function putBack(r: Row) {
  await sql`delete from read_correction where item_result_id = ${r.id} and by = ${ME}`;
  await sql`update item_result set status = ${r.status}, state = ${r.state}, misconception_codes = ${r.misconception_codes},
            working_shown = ${r.working_shown} where id = ${r.id}`;
}

test("the paper counts what the engine counts, and shows each answer with the child's own writing", async ({ page }) => {
  const [a] = await sql<{ id: string; paper: string; n: number }[]>`
    select r.id, c.sheet_instance_id as paper,
           (select count(*)::int from item_result q join capture k on k.id = q.capture_id
             where k.sheet_instance_id = c.sheet_instance_id and k.superseded_by is null and q.status in ('unreadable', 'needs_teacher')) as n
    ${LIVE} and r.status = 'unreadable' and r.state = 'candidate' order by r.id limit 1`;
  await onPaper(page, a.id);
  // every answer the engine could not settle is a row at the top of the table (the paper's spot-check, an answer it did settle, is with them)
  await expect(page.locator("tbody:not([hidden]) > tr[data-q]").filter({ hasNotText: "Spot-check" })).toHaveCount(a.n);
  const writing = page.locator("figure[data-block=PageImage] img").first(); // the page as photographed (S22 C1): the one picture the Check page draws
  await expect.poll(() => writing.evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 15_000 }).toBeGreaterThan(0);
});

test("the reader's guess is shown as the system read it and needs no press; a fix settles the answer in the person's name, and the count drops", async ({ page }) => {
  const [a] = await sql<{ id: string; guess: string }[]>`
    select r.id, r.raw_read::jsonb ->> 'guess' as guess ${LIVE} and r.status = 'unreadable' and r.state = 'candidate'
    and coalesce(r.raw_read::jsonb ->> 'guess', '') <> '' order by r.id limit 1`;
  expect(a, "an unclear reading with a guess").toBeTruthy();
  const before = await keep(a.id);
  try {
    await onPaper(page, a.id);
    const left = await judging(page);
    await expect(read(page, a.id)).toHaveText(a.guess);
    await expect(box(page, a.id)).toHaveValue("");
    await expect(row(page, a.id)).toContainText("The system was unsure: glance at the picture, fix it only if it is wrong.");
    expect(await sql`select 1 from read_correction where item_result_id = ${a.id}`).toHaveLength(0);
    await box(page, a.id).fill("12");
    await box(page, a.id).press("Enter");
    await expect.poll(async () => (await keep(a.id)).status, { timeout: 15_000 }).not.toBe("unreadable");
    const [said] = await sql`select human_read, by from read_correction where item_result_id = ${a.id}`;
    expect(said).toEqual({ human_read: "12", by: ME });
    await expect(row(page, a.id)).toContainText(`You fixed it: the system read ${a.guess}.`);
    await expect.poll(() => judging(page)).toBe(left - 1);
  } finally {
    await putBack(before);
  }
});

test("typing what the child wrote marks it, and a blank is B in Fix reading", async ({ page }) => {
  const rows = await sql<{ id: string }[]>`
    select r.id ${LIVE} and r.status = 'unreadable' and r.state = 'candidate' order by r.id desc limit 2`;
  expect(rows.length, "two unclear readings").toBe(2);
  const [typed, empty] = rows;
  const before = await Promise.all(rows.map((r) => keep(r.id)));
  try {
    await onPaper(page, typed.id);
    await box(page, typed.id).fill("12");
    await box(page, typed.id).press("Tab");
    await expect.poll(async () => (await keep(typed.id)).status, { timeout: 15_000 }).not.toBe("unreadable");
    expect((await sql`select human_read from read_correction where item_result_id = ${typed.id}`)[0].human_read).toBe("12");

    await onPaper(page, empty.id);
    await box(page, empty.id).press("b");
    await expect.poll(async () => (await keep(empty.id)).status, { timeout: 15_000 }).toBe("blank");
  } finally {
    for (const b of before) await putBack(b);
  }
});

// A sentence is a person's to mark: code cannot (ADR 0137 point 4). A number is never pressed right, wrong or blank: its reading is left alone, fixed, or said blank by B.
test("judging one answer settles that answer only — nothing else on the paper is signed off", async ({ page }) => {
  const [a] = await sql<{ id: string; capture_id: string }[]>`
    select r.id, r.capture_id ${LIVE} and r.status = 'needs_teacher' and r.state = 'candidate' and not ${NUMBER}
      and not exists (select 1 from read_correction rc where rc.item_result_id = r.id) order by r.id limit 1`;
  expect(a, "an answer only a person can judge").toBeTruthy();
  const [digits] = await sql<{ id: string }[]>`
    select r.id ${LIVE} and r.capture_id = ${a.capture_id} and r.status = 'needs_teacher' and r.raw_read::jsonb ->> 'answer_state' = 'written' and ${notHeld} and ${NUMBER} order by r.id limit 1`;
  const before = await keep(a.id);
  const confirmed = async () =>
    (await sql`select count(*)::int as n from item_result where capture_id = ${a.capture_id} and state = 'confirmed'`)[0].n;
  const signedBefore = await confirmed();
  try {
    await onPaper(page, a.id);
    // a number waiting for a person has no button at all (ADR 0160): no Reading correct, no Blank, never Right or Wrong; what the child wrote
    // is fixed in its box, and code marks it
    await expect(row(page, digits.id).locator("button[data-accept], button[data-mark-btn]")).toHaveCount(0);
    await expect(box(page, digits.id)).toBeEnabled();
    await box(page, a.id).fill("the tens place");
    await row(page, a.id).locator("button[data-mark-btn=wrong]").click();
    await expect.poll(async () => (await keep(a.id)).status, { timeout: 15_000 }).toBe("wrong");
    expect((await keep(a.id)).state).toBe("candidate");
    expect(await confirmed()).toBe(signedBefore);
    // recorded as a judgement, never as a reading the reader's gold set would count (2026-09-21)
    const [judged] = await sql`select by, judged from read_correction where item_result_id = ${a.id} and judged is not null`;
    expect(judged).toMatchObject({ by: ME, judged: "wrong" });
  } finally {
    await putBack(before);
  }
});

// ADR 0029: a wrong or a blank on the engine's reading alone waits for a person, shown as the system read it; it needs no press of its own
// (ADR 0160: sign-off stands behind it), and a word typed in its Fix reading settles it.
for (const held of [
  { kind: "wrong", tag: "Read as wrong", why: "read as a wrong answer%", says: "a wrong answer. Every wrong answer is checked by a person before it counts.", status: "wrong" },
  { kind: "blank", tag: "Read as blank", why: "read as blank%", says: "The reader found nothing written here. Every blank is checked by a person before it counts.", status: "blank" },
]) {
  test(`a ${held.kind} the engine read is held for a person, shown as read with nothing to press, and settles by a word in Fix reading`, async ({ page }) => {
    const [a] = await sql<{ id: string; guess: string }[]>`
      select r.id, r.raw_read::jsonb ->> 'guess' as guess ${LIVE} and r.status = 'needs_teacher'
      and r.state = 'candidate' and r.raw_read::jsonb ->> 'why' like ${held.why} and ${NUMBER} order by r.id limit 1`;
    expect(a, `a ${held.kind} held for a person`).toBeTruthy();
    const before = await keep(a.id);
    try {
      await onPaper(page, a.id);
      await expect(tag(page, a.id)).toHaveText(held.tag);
      await expect(focused(page)).toContainText(held.says);
      // the mark the engine's own reading earns is the row's result, and nothing is written by showing it
      await expect(row(page, a.id).locator("[data-chip]")).toHaveText(held.kind === "blank" ? "Blank" : "Wrong");
      expect(await sql`select 1 from read_correction where item_result_id = ${a.id}`).toHaveLength(0);
      await expect(read(page, a.id)).toHaveText(held.kind === "blank" ? "blank" : a.guess);
      await expect(box(page, a.id)).toHaveValue("");
      await expect(row(page, a.id).locator("button[data-accept], button[data-mark-btn]")).toHaveCount(0);
      // B says the child wrote nothing; what the reader read, typed, says the child wrote that
      if (held.kind === "blank") await box(page, a.id).press("b");
      else {
        await box(page, a.id).fill(a.guess);
        await box(page, a.id).press("Enter");
      }
      await expect.poll(async () => (await keep(a.id)).status, { timeout: 15_000 }).toBe(held.status);
      const [said] = await sql`select human_read, by from read_correction where item_result_id = ${a.id}`;
      expect(said).toEqual({ human_read: held.kind === "blank" ? "" : a.guess, by: ME });
    } finally {
      await putBack(before);
    }
  });
}

// Nimish, 2026-09-22: "the system isn't taking text answers". An explanation the reader saw as blank was
// held; typing the child's words kept it held, Right and Wrong stayed hidden, and nine saves settled nothing.
test("an explanation held as blank takes the child's words, then asks for Right or Wrong", async ({ page }) => {
  const [a] = await sql<{ id: string; paper: string }[]>`
    select r.id, c.sheet_instance_id as paper ${LIVE} and r.state = 'candidate' and r.raw_read::jsonb ->> 'why' like 'read as blank%'
      and not ${NUMBER} and not exists (select 1 from read_correction rc where rc.item_result_id = r.id)
    order by r.id limit 1`;
  expect(a, "an explanation held as blank").toBeTruthy();
  const before = await keep(a.id);
  try {
    await onPaper(page, a.id);
    const card = row(page, a.id);
    await box(page, a.id).fill("because the number is big");
    await box(page, a.id).press("Enter");
    // the words are kept beside the reading, and the row asks for a person's Right or Wrong: code cannot mark a sentence
    await expect(card.getByText("Code cannot mark these words: say Right or Wrong.")).toBeVisible();
    expect((await sql`select human_read from read_correction where item_result_id = ${a.id} and judged is null`)[0].human_read).toBe("because the number is big");
    await card.locator("button[data-mark-btn=right]").click();
    await expect.poll(async () => (await keep(a.id)).status, { timeout: 15_000 }).toBe("correct");
  } finally {
    await putBack(before);
  }
});

test("on its paper, a held answer asks what the child wrote with the reading filled in, its mark shown and not asked for", async ({ page }) => {
  const [a] = await sql<{ id: string; paper: string; read: string }[]>`
    select r.id, c.sheet_instance_id as paper, r.raw_read::jsonb ->> 'child_answer' as read ${LIVE}
    and r.status = 'needs_teacher' and r.state = 'candidate' and r.raw_read::jsonb ->> 'why' like 'read as a wrong answer%'
    order by r.id limit 1`;
  expect(a, "a wrong answer held for a person").toBeTruthy();
  await onPaper(page, a.id);
  await expect(focused(page)).toContainText(`The reader read ${a.read}, a wrong answer.`);
  await expect(read(page, a.id)).toHaveText(a.read);
  await expect(box(page, a.id)).toHaveValue("");
  // its result is shown as the engine's reading earns it: nobody is asked to work it out
  await expect(row(page, a.id).locator("[data-chip]")).toHaveText("Wrong");
});

test("each paper has one spot-check, an answer the engine was sure of, asked the same way", async ({ page }) => {
  // The page's own rule: per paper, the settled answer with the smallest md5 of its id — shown while
  // it is still a candidate and no person has looked at it. Chitra's paper is the one no other test settles.
  const [spot] = await sql<{ id: string; read: string }[]>`
    select s.id, s.read from (
      select distinct on (c.sheet_instance_id) r.id, r.state, r.raw_read::jsonb ->> 'child_answer' as read ${LIVE}
      and c.path = 'S4TEST-4.pdf' and r.status in ('correct', 'wrong', 'blank')
      and r.raw_read::jsonb ->> 'answer_state' = 'written'
      order by c.sheet_instance_id, md5(r.id::text)) s
    where s.state = 'candidate' and not exists (select 1 from read_correction rc where rc.item_result_id = s.id)`;
  expect(spot, "Chitra's paper has its spot-check").toBeTruthy();
  await onPaper(page, spot.id);
  await expect(tag(page, spot.id)).toHaveText("Spot-check");
  await expect(read(page, spot.id)).toHaveText(spot.read);
  await expect(page.locator("tbody:not([hidden]) > tr[data-q]").filter({ hasText: "Spot-check" })).toHaveCount(1);
});

// Nimish, 2026-09-22: "go student by student and within student — choose an assessment and then look at
// all questions within that". A child's page lists the papers read; each opens and steps to the next.
test("a child's papers open from their page, and each steps to the child's next paper", async ({ page }) => {
  // a child's papers on two different assessments, oldest first (twin copies share an address)
  const [c] = await sql<{ child_id: string; first: string; second: string; n: number }[]>`
    with one as (
      select distinct on (si.child_id, si.sheet_template_id) si.child_id, si.id::text as id, t.key ->> 'date' as d, si.created_at
      from sheet_instance si join sheet_template t on t.id = si.sheet_template_id
      where exists (select 1 ${LIVE} and c.sheet_instance_id = si.id)
      order by si.child_id, si.sheet_template_id, si.created_at),
    p as (select *, row_number() over (partition by child_id order by d, created_at) as k, count(*) over (partition by child_id)::int as n from one)
    select child_id, max(id) filter (where k = 1) as first, max(id) filter (where k = 2) as second, max(n) as n
    from p group by child_id having max(n) >= 2 order by child_id limit 1`;
  expect(c, "a child with two papers read").toBeTruthy();
  await page.goto(`/growth/${c.child_id}`);
  await page.locator(`a[href="${await paperAt({ sheet: c.first })}"]`).first().click();
  await expect(page.getByRole("heading", { name: "Check the answers" })).toBeVisible();
  const walk = page.getByLabel("This child's papers");
  await expect(walk).toContainText(/This child's other papers: \d+ in all/);
  await expect(walk.getByRole("link", { name: /← previous \(\d+ of \d+\)/ })).toHaveCount(0);
  const here = page.url();
  await walk.getByRole("link", { name: /next \(\d+ of \d+\) →/ }).click();
  await expect(page).not.toHaveURL(here);
  await expect(page.getByLabel("This child's papers").getByRole("link", { name: /← previous \(\d+ of \d+\)/ })).toBeVisible();
});

// ADR 0032: until the reader has earned 95% on a kind of question, a right answer waits too (shown as the system read it) and the queue
// says so. The answer taken (fixed order) reads its own key ("82" on S4TEST-1 is marked correct against 62, and re-marks wrong) on the child's only copy.
test("a right answer of a kind the reader is not yet trusted on waits, shown as read, and settles by its reading in Fix reading", async ({ page }) => {
  const [a] = await sql<{ id: string; raw_read: string; read: string }[]>`
    select r.id, r.raw_read, r.raw_read::jsonb ->> 'child_answer' as read ${LIVE} and r.status = 'correct' and r.state = 'candidate'
      and r.raw_read::jsonb ->> 'child_answer' = coalesce(i.spec ->> 'answer', i.responses -> 0 ->> 'answer') and not exists (select 1 from sheet_instance s join sheet_instance o on o.child_id = s.child_id and o.sheet_template_id = s.sheet_template_id and o.id <> s.id join capture oc on oc.sheet_instance_id = o.id and oc.superseded_by is null where s.id = c.sheet_instance_id)
      and not exists (select 1 from read_correction rc where rc.item_result_id = r.id) order by c.path, r.rid limit 1`;
  expect(a, "a right answer still a candidate").toBeTruthy();
  const before = await keep(a.id);
  try {
    const held = JSON.stringify({
      ...JSON.parse(a.raw_read),
      why: "read as a right answer; a person checks every answer of this kind until the reader is trusted on it (41 of the last 50 right)",
      guess: a.read,
    });
    await sql`update item_result set status = 'needs_teacher', raw_read = ${held} where id = ${a.id}`;
    await onPaper(page, a.id);
    await expect(tag(page, a.id)).toHaveText("Not trusted");
    await expect(focused(page)).toContainText("This kind of question is not yet trusted (41 of the last 50 right)");
    await expect(row(page, a.id).locator("[data-chip]")).toHaveText("Right");
    await expect(read(page, a.id)).toHaveText(a.read);
    await expect(box(page, a.id)).toHaveValue("");
    await box(page, a.id).fill(a.read);
    await box(page, a.id).press("Enter");
    await expect.poll(async () => (await keep(a.id)).status, { timeout: 15_000 }).toBe("correct");
  } finally {
    await sql`update item_result set raw_read = ${a.raw_read} where id = ${a.id}`;
    await putBack(before);
  }
});

test("the second reader's guess is shown as the system read it, on the paper", async ({ page }) => {
  const [a] = await sql<{ id: string; raw_read: string; paper: string }[]>`
    select r.id, r.raw_read, c.sheet_instance_id as paper ${LIVE} and r.state = 'candidate'
      and r.raw_read::jsonb ->> 'why' like '%numbers in the region%' and coalesce(r.raw_read::jsonb ->> 'guess', '') = ''
      and not exists (select 1 from read_correction rc where rc.item_result_id = r.id) order by r.id limit 1`;
  expect(a, "an answer the reader gave up on").toBeTruthy();
  try {
    const guessed = JSON.stringify({ ...JSON.parse(a.raw_read), guess: "282", guess_by: "read_with_examples with 3 of the child's answers" });
    await sql`update item_result set raw_read = ${guessed} where id = ${a.id}`;
    await onPaper(page, a.id);
    await expect(tag(page, a.id)).toHaveText("Guess");
    await expect(says(page, a.id)).toHaveText(/A guess from the handwriting model, shown 3 of the child.s own answers: 282\. Check the outlined box in the picture; if it is empty, choose Blank\./);
    await expect(says(page, a.id)).toBeVisible();
    await expect(read(page, a.id)).toHaveText("282");
    await expect(box(page, a.id)).toHaveValue("");
  } finally {
    await sql`update item_result set raw_read = ${a.raw_read} where id = ${a.id}`;
  }
});

test("where the two readers disagree, both readings are shown, on the paper", async ({ page }) => {
  // ADR 0091: the box reader guessed 47, the second reader read 41; the answer waits for a person with both
  const [a] = await sql<{ id: string; raw_read: string; paper: string }[]>`
    select r.id, r.raw_read, c.sheet_instance_id as paper ${LIVE} and r.state = 'candidate'
      and r.raw_read::jsonb ->> 'why' like '%numbers in the region%' and coalesce(r.raw_read::jsonb ->> 'guess', '') = ''
      and not exists (select 1 from read_correction rc where rc.item_result_id = r.id) order by r.id limit 1`;
  expect(a, "an answer the reader did not stand behind").toBeTruthy();
  try {
    const why = "under the confidence floor; the second reader, shown 3 of the child's answers, read 41";
    const both = JSON.stringify({ ...JSON.parse(a.raw_read), why, guess: "47", second_read: "41", boxes: 2 });
    await sql`update item_result set raw_read = ${both} where id = ${a.id}`;
    await onPaper(page, a.id);
    await expect(tag(page, a.id)).toHaveText("Disagree");
    await expect(says(page, a.id)).toHaveText(/Two readers disagree\. The reader reads 47; the second reader, shown the child's own answers, reads 41/);
    await expect(says(page, a.id)).toBeVisible();
  } finally {
    await sql`update item_result set raw_read = ${a.raw_read} where id = ${a.id}`;
  }
});

test("the Reading view of Assessments says how the reader is doing, with the database's own numbers", async ({ page }) => {
  // checked: typed, or signed off after it waited for a person (ADR 0090); an answer the reader settled alone is not
  const [n] = await sql<{ checked: number }[]>`
    with latest as (select distinct on (rc.item_result_id) rc.item_result_id, rc.judged from read_correction rc order by rc.item_result_id, rc.created_at desc)
    select count(*)::int as checked from item_result r join capture c on c.id = r.capture_id left join latest l on l.item_result_id = r.id
    where c.superseded_by is null and l.judged is null
      and (l.item_result_id is not null or (r.state = 'confirmed' and coalesce(r.raw_read::jsonb ->> 'why', '') <> ''))`;
  // the Upload papers page is retired (page charter B6): the reader's record is the Assessments board's Reading view
  await page.goto("/children/assessments?view=reading");
  const panel = page.locator("section[data-card]", { has: page.getByRole("heading", { name: "How the reader is doing" }) });
  await expect(panel.getByText(`In every class, people have checked ${n.checked} answers the reader read.`)).toBeVisible();
  // one table, by day first; each kind of question's standing is a click away (goals/u10-tables-read-straight.yaml)
  await expect(panel.getByRole("table")).toHaveCount(1);
  await panel.locator("select[name=reader]").selectOption("kind");
  await expect(panel.getByText(/a person checks every answer|trusted: settles alone/).first()).toBeVisible();
});

test("the paper screen an answer is checked on fits a phone", async ({ page }) => {
  await page.goto("/my-day");
  await page.getByRole("heading", { level: 1, name: /^My day/ }).waitFor();
  const [a] = await sql<{ id: string }[]>`select r.id ${LIVE} and r.status = 'unreadable' and r.state = 'candidate' order by r.id limit 1`;
  await page.setViewportSize({ width: 400, height: 860 });
  await page.goto(await answerAt(a.id), { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Check the answers");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
