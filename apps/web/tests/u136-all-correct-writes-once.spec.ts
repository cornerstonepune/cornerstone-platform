/**
 * U136 — what the paper's one button writes (ADR 0137 point 4; S22 C1 and C6; the review of 4 Dec 2026). "All correct" accepts every reading
 * the reader stands behind as shown, in the person's name, signs the paper off and opens the next child's. It writes each answer once: pressed
 * twice, pressed again after an answer that never came back, or pressed by two people at once, nothing is written twice; a row whose save
 * fails stops it with nothing signed off; and a page opened before another person's word never writes over that word.
 *
 * The papers are the test's own (tests/check-page.ts). A class of five on one worksheet: Asha's, Bina's and Chitra's copies are back, Dev's
 * and Esha's are not. A second class on six sums and a sentence: Gita's copy with one of each kind of row, Hari's for a save that fails
 * midway, Kiran's for a page gone stale, Leela's for two presses at once.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aClass, aReadPaper, aWorksheet } from "./rows";
import { paperAt } from "./paper-screen";
import { ME, SUMS, SUM_ITEMS, aCopy, addressOf, bar, blank, box, chip, heldPress, mark, note, open, reading, right, row, sendPress, shoot, signOff, stored, unsure, wrong, type Made } from "./check-page";
import { ENGINE_PORT } from "../playwright.config";

// Not @core: the browser core is at its budget of 120. The nightly suite runs it.
test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1280, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());
const db = stored(sql);

const WORDS = "Which place did you regroup?";
const OUT = ["CSU136D4", "CSU136E5"];
let asha: Made, bina: Made, chitra: Made, gita: Made, hari: Made, kiran: Made, leela: Made, mira: Made, nila: Made, omar: Made;
let omarAgain: () => Promise<Made>;

test.beforeAll(async ({ browser }) => {
  const kids = await aClass(sql, "U136-ALL", "G2", ["Asha", "Bina", "Chitra", "Dev", "Esha"]);
  const w = await aWorksheet(sql, { code: "U136-A", title: "U136 paper", date: "2026-12-01", band: "G2", week: "U136-WEEK", items: SUM_ITEMS });
  const all = ["84", "85", "95", "83", "82", "44"];
  // Asha: the reader unsure of 84, 73 read where the child wrote 85, a blank, and three it settled
  asha = await aCopy(sql, browser, { qr: "CSU136A1", child: kids.Asha, on: w, questions: SUMS, wrote: ["84", "85", "", ...all.slice(3)], reads: [unsure("84", 1), wrong("73", 2), blank(3), right, right, right] });
  bina = await aCopy(sql, browser, { qr: "CSU136B2", child: kids.Bina, on: w, questions: SUMS, wrote: ["80", ...all.slice(1)], reads: [wrong("80", 1), right, right, right, right, right] });
  chitra = await aCopy(sql, browser, { qr: "CSU136C3", child: kids.Chitra, on: w, questions: SUMS, wrote: ["", ...all.slice(1)], reads: [blank(1), right, right, right, right, right] });
  // Dev and Esha: their copies were given out and are not back (and nobody has said they were away)
  const [{ tenant_id }] = await sql<{ tenant_id: string }[]>`select tenant_id from sheet_instance where id = ${asha.sheet}`;
  for (const [qr, child] of [[OUT[0], kids.Dev], [OUT[1], kids.Esha]]) {
    await sql`insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, print_status)
              select ${tenant_id}, ${qr}, ${w.template}, ${child}, 'with_teacher' where not exists (select 1 from sheet_instance where qr_code = ${qr})`;
  }
  await sql`delete from flow_run where flow = 'absent' and request ->> 'qr' = any(${OUT})`;

  const more = await aClass(sql, "U136-MIX", "G2", ["Gita", "Hari", "Kiran", "Leela", "Mira", "Nila", "Omar"]);
  const m = await aWorksheet(sql, { code: "U136-M", title: "U136 mixed paper", date: "2026-12-01", band: "G2", week: "U136-WEEK", items: [...SUM_ITEMS, { n: 7, page: 1, kind: "text", rung: "X1", question: WORDS }] });
  const asked = [...SUMS, WORDS];
  // Gita: a wrong answer read (74), two readings the reader was unsure of, three it settled, and a sentence, which only a person reads
  gita = await aCopy(sql, browser, {
    qr: "CSU136G1", child: more.Gita, on: m, questions: asked, wrote: ["74", "85", "", "83", "82", "44", "the tens"], states: { 6: "for_a_person" },
    reads: [wrong("74", 1), unsure("35", 2), unsure("9", 3), right, right, right, { status: "needs_teacher", why: "a tick or a sentence is a person's to read", ...box(7) }],
  });
  // Hari, Kiran, Leela: readings the reader stands behind, then what it settled
  hari = await aCopy(sql, browser, { qr: "CSU136H2", child: more.Hari, on: m, questions: asked, wrote: ["80", "58", "", ...all.slice(3)], reads: [wrong("80", 1), wrong("58", 2), blank(3), right, right, right] });
  kiran = await aCopy(sql, browser, { qr: "CSU136K3", child: more.Kiran, on: m, questions: asked, wrote: ["41", ...all.slice(1)], reads: [wrong("47", 1), right, right, right, right, right] });
  leela = await aCopy(sql, browser, { qr: "CSU136L4", child: more.Leela, on: m, questions: asked, wrote: ["80", "", ...all.slice(2)], reads: [wrong("80", 1), blank(2), right, right, right, right] });
  // Mira: a sentence, which only a person reads and marks
  mira = await aCopy(sql, browser, {
    qr: "CSU136M5", child: more.Mira, on: m, questions: asked, wrote: [...all, "the ones"], states: { 6: "for_a_person" },
    reads: [right, right, right, right, right, right, { status: "needs_teacher", why: "a tick or a sentence is a person's to read", ...box(7) }],
  });
  nila = await aCopy(sql, browser, { qr: "CSU136N6", child: more.Nila, on: m, questions: asked, wrote: ["80", ...all.slice(1)], reads: [wrong("80", 1), right, right, right, right, right] });
  // Omar: every answer settled, the paper waiting only to be signed off; read a second time in the middle of a sign-off
  omarAgain = () => aReadPaper(sql, { qr: "CSU136O7", child: more.Omar, template: m.template, items: m.items, reads: [right, right, right, right, right, right] });
  omar = await omarAgain();
  await sql.unsafe("drop trigger if exists u136_refuse on read_correction");
});

const words = async (id: string) => (await db.said(id)).filter((r) => r.judged === null).map(({ human_read, by }) => ({ human_read, by }));
const states = async (p: Made) => (await Promise.all(p.results.map(db.answer))).map((r) => r.state);

test("All correct confirms every row the reader stands behind in the person's name, signs the paper off and opens the next child's", async ({ page }) => {
  await open(page, asha);
  const spot = await db.spotOf(asha);
  // the reader only guessed at question 1: one act on its row first (Enter keeps 84), and then the button is on
  await expect(signOff(page)).toBeDisabled();
  await reading(page, asha.results[0]).press("Enter");
  await expect(note(page, asha.results[0])).toHaveText("you confirmed 84");
  await expect(signOff(page)).toHaveText("All correct: sign off and open the next child");
  await signOff(page).click();
  // Bina's paper takes this one's place
  await expect(page).toHaveURL(await addressOf(bina));
  await expect(page.locator("[data-section=details]")).toContainText("Paper 2 of 3 back");
  // each row is said as it stood, by this person: the guess she confirmed, the wrong reading, the blank, the spot-check
  expect(await words(asha.results[0])).toEqual([{ human_read: "84", by: ME }]);
  expect(await words(asha.results[1])).toEqual([{ human_read: "73", by: ME }]);
  expect(await words(asha.results[2])).toEqual([{ human_read: "", by: ME }]);
  expect((await words(spot)).map((r) => r.by)).toEqual([ME]);
  // and the paper is signed off in their name: every answer evidence, the three signals as they were marked
  const now = await Promise.all(asha.results.map(db.answer));
  expect(now.map((r) => r.state)).toEqual(Array(6).fill("confirmed"));
  expect(new Set(now.map((r) => r.confirmed_by))).toEqual(new Set([ME]));
  expect(now.map((r) => r.status)).toEqual(["correct", "wrong", "blank", "correct", "correct", "correct"]);
  expect(await db.evidence(asha.results)).toEqual(asha.results.map((id) => ({ id, n: 1, by: [ME] })));
});

test("after the last paper back the page counts the papers, and one button marks the ones not back away and finishes", async ({ page }) => {
  // Bina's, then Chitra's, which is the last one back
  await open(page, bina);
  await signOff(page).click();
  await expect(page).toHaveURL(await addressOf(chitra));
  await expect(page.locator("[data-ready]")).toBeAttached();
  await expect(signOff(page)).toHaveText("All correct: sign off");
  await signOff(page).click();
  const line = page.getByRole("status").filter({ hasText: "papers back are signed off" });
  await expect(line).toContainText("3 of 3 papers back are signed off · 2 not back");
  await expect(line).toContainText("Not back: Dev, Esha. A paper marked away does not hold the assessment back.");
  await shoot(page, "f-last-paper-signed-off-not-back");
  expect(await states(chitra)).toEqual(Array(6).fill("confirmed"));
  await line.getByRole("button", { name: "Mark 2 away and finish" }).click();
  await expect(page).toHaveURL(/\/children\/assessments\/[^/]+$/);
  const away = await sql<{ qr: string; away: boolean; by: string }[]>`
    select request ->> 'qr' as qr, (request ->> 'away')::boolean as away, request ->> 'by' as by from flow_run
    where flow = 'absent' and request ->> 'qr' = any(${OUT}) order by 1`;
  expect([...away]).toEqual(OUT.map((qr) => ({ qr, away: true, by: ME })));
});

// A wrong reading left as it is, a reading typed over, a Blank, the settled rows, and a sentence judged in its row: what is written of each.
test("All correct writes each answer once: its mark, who confirmed it, the words said of it, one piece of evidence", async ({ page }) => {
  const [held, typed, empty, , , , sentence] = gita.results;
  const spot = await db.spotOf(gita);
  await open(page, gita);
  await expect(page.locator("[data-summary]")).toHaveText(/^7 read: .+ · 5 wait for the educator: Reading correct or Blank on each$/);
  // typed over: the reader guessed 35, the child wrote 85. Blank: the reader guessed 9, the box is empty.
  await reading(page, typed).fill("85");
  await reading(page, typed).press("Enter");
  await expect(chip(page, typed)).toHaveText("Right");
  await row(page, empty).getByRole("button", { name: "Blank for question 3" }).click();
  await expect(chip(page, empty)).toHaveText("Blank");
  // the sentence is read by a person: until it has a word and a mark the button is off, and says which question
  await expect(row(page, sentence)).toContainText("To read");
  await expect(signOff(page)).toBeDisabled();
  await expect(bar(page)).toContainText("Question 7 still needs a click from you");
  await reading(page, sentence).fill("the tens");
  await mark(page, sentence, "right").click();
  await expect(chip(page, sentence)).toHaveText("Right");
  await expect(signOff(page)).toBeEnabled();
  // the wrong answer is left exactly as the reader read it
  await expect(reading(page, held)).toHaveValue("74");
  await expect(chip(page, held)).toHaveText("Wrong");

  // the first press reaches the server, and its answer is lost on the way back
  let lost = 0;
  await page.route("**/*", async (route) => {
    if (route.request().method() !== "POST" || lost) return route.continue();
    lost++;
    await route.fetch();
    await route.abort();
  });
  await signOff(page).dblclick(); // a double press is one press
  await expect(page.locator("[data-sign-error]")).toHaveText("No answer came back. Press again: nothing is written twice.");
  expect(lost).toBe(1);
  await page.unroute("**/*");
  await signOff(page).click();
  await expect(page).toHaveURL(await addressOf(hari)); // signed off, and the next paper takes its place

  // each answer: its mark, signed off, by this person
  const now = await Promise.all(gita.results.map(db.answer));
  expect(now.map((r) => r.status)).toEqual(["wrong", "correct", "blank", "correct", "correct", "correct", "correct"]);
  expect(now.map((r) => r.state)).toEqual(Array(7).fill("confirmed"));
  expect(now.map((r) => r.confirmed_by)).toEqual(Array(7).fill(ME));
  // what was said of each, once: the reading as it stood, the reading typed, nothing written; of a settled row nothing, but the spot-check
  expect(await db.said(held)).toEqual([{ human_read: "74", by: ME, judged: null }]);
  expect(await db.said(typed)).toEqual([{ human_read: "85", by: ME, judged: null }]);
  expect(await db.said(empty)).toEqual([{ human_read: "", by: ME, judged: null }]);
  for (const id of gita.results.slice(3, 6)) expect(await db.said(id), id === spot ? "the spot-check" : "a settled row").toHaveLength(id === spot ? 1 : 0);
  expect((await db.said(spot))[0]).toMatchObject({ by: ME, judged: null });
  // the sentence: the words the person typed, then their judgement, whose row carries what the box showed when it was pressed (the words)
  expect(await db.said(sentence)).toEqual([{ human_read: "the tens", by: ME, judged: null }, { human_read: "the tens", by: ME, judged: "correct" }]);
  // exactly one piece of evidence for each answer, in the signer's name
  expect(await db.evidence(gita.results)).toEqual(gita.results.map((id) => ({ id, n: 1, by: [ME] })));
});

test("a row whose save fails midway stops the sign-off: nothing is signed off, and pressed again nothing is written twice", async ({ page }) => {
  const [one, two, three] = hari.results;
  const spot = await db.spotOf(hari);
  await open(page, hari);
  // the database refuses a word on question 2, as the engine failing on that one row would
  await sql.unsafe(`create or replace function test_fixture.u136_refuse() returns trigger language plpgsql as $$ begin raise exception 'u136: this reading is refused'; end $$`);
  await sql.unsafe(`create trigger u136_refuse before insert on read_correction for each row when (new.item_result_id = '${two}'::uuid) execute function test_fixture.u136_refuse()`);
  try {
    await signOff(page).click();
    await expect(page.locator("[data-sign-error]")).toContainText("Nothing was changed");
    await expect(row(page, two)).toHaveAttribute("aria-current", "true");
    // the row before it is confirmed and stays so; the failed row and the rows after it are untouched; nothing is signed off
    expect(await db.said(one)).toEqual([{ human_read: "80", by: ME, judged: null }]);
    expect(await db.said(two)).toEqual([]);
    expect(await db.said(three)).toEqual([]);
    expect(await db.said(spot)).toEqual([]);
    expect(await states(hari)).toEqual(Array(6).fill("candidate"));
    expect((await db.answer(two)).status).toBe("needs_teacher");
    expect((await db.evidence(hari.results)).map((e) => e.n)).toEqual(Array(6).fill(0));
    await expect(signOff(page)).toBeEnabled();
  } finally {
    await sql.unsafe("drop trigger if exists u136_refuse on read_correction");
  }
  // pressed again once the row can be saved: the paper is signed off, and question 1 was not said a second time
  await signOff(page).click();
  await expect(page).toHaveURL(await addressOf(kiran));
  expect(await db.said(one)).toEqual([{ human_read: "80", by: ME, judged: null }]);
  expect(await db.said(two)).toEqual([{ human_read: "58", by: ME, judged: null }]);
  expect(await db.said(three)).toEqual([{ human_read: "", by: ME, judged: null }]);
  expect(await states(hari)).toEqual(Array(6).fill("confirmed"));
  expect((await Promise.all(hari.results.map(db.answer))).map((r) => r.status)).toEqual(["wrong", "wrong", "blank", "correct", "correct", "correct"]);
  expect(await db.evidence(hari.results)).toEqual(hari.results.map((id) => ({ id, n: 1, by: [ME] })));
});

test("a page opened before another person's word does not write over it: the sign-off is refused and the row is shown as it now stands", async ({ page }) => {
  const OTHER = "another.educator@cornerstone.test";
  const id = kiran.results[0];
  await open(page, kiran); // A's page: the reader read 47
  await expect(reading(page, id)).toHaveValue("47");
  // B, on another page, says the child wrote 41: the answer is marked and no longer waits
  const res = await fetch(`http://127.0.0.1:${ENGINE_PORT}/capture/correct`, {
    method: "POST", headers: { "X-Engine-Key": process.env.E2E_ENGINE_KEY!, "content-type": "application/json" },
    body: JSON.stringify({ result_id: id, human_read: "41", by: OTHER }),
  });
  expect(res.ok).toBe(true);
  // A presses the button on the page as it was: nothing of A's is written, and A is told
  await signOff(page).click();
  await expect(page.locator("[data-sign-error]")).toHaveText("Question 1: another person has said what is written since this page was opened. Look again, then press.");
  expect(await db.said(id)).toEqual([{ human_read: "41", by: OTHER, judged: null }]);
  expect(await states(kiran)).toEqual(Array(6).fill("candidate"));
  expect((await db.evidence(kiran.results)).map((e) => e.n)).toEqual(Array(6).fill(0));
  // the row is drawn again from what is stored, in view (its group opens): B's 41, and it says it changed
  await expect(row(page, id)).toBeVisible();
  await expect(reading(page, id)).toHaveValue("41");
  await expect(note(page, id)).toHaveText("changed since you opened this page: look again");
  // typing over it from a page as stale is refused the same way (the row's own save sends what the page was drawn from)
  await sql`insert into read_correction (tenant_id, child_id, capture_id, item_result_id, model_read, human_read, by)
            select r.tenant_id, si.child_id, c.id, r.id, '47', '14', ${OTHER} from item_result r join capture c on c.id = r.capture_id join sheet_instance si on si.id = c.sheet_instance_id where r.id = ${id}`;
  await row(page, id).locator("details[data-menu] > summary").click(); // it no longer waits: its box is opened from its "⋯"
  await row(page, id).getByRole("button", { name: /^Change the reading/ }).click();
  await reading(page, id).fill("47");
  await reading(page, id).press("Tab");
  await expect(note(page, id)).toHaveText("changed since you opened this page: look again");
  await expect(reading(page, id)).toHaveValue("14");
  expect((await db.said(id)).map((r) => r.human_read)).toEqual(["41", "14"]);
});

test("two presses at the same moment sign the paper off once: one word for each row, one piece of evidence for each answer", async ({ page }) => {
  await open(page, leela);
  const spot = await db.spotOf(leela);
  // the press as the page sends it, held back, then sent twice at once (two people, or one press sent twice)
  const press = await heldPress(page, leela.sheet, () => signOff(page).click());
  const both = await Promise.all([0, 1].map(() => sendPress(page, press)));
  expect(both.map((r) => r.status())).toEqual([200, 200]);
  expect(await states(leela)).toEqual(Array(6).fill("confirmed"));
  expect(await db.said(leela.results[0])).toEqual([{ human_read: "80", by: ME, judged: null }]);
  expect(await db.said(leela.results[1])).toEqual([{ human_read: "", by: ME, judged: null }]);
  for (const id of leela.results.slice(2)) expect(await db.said(id)).toHaveLength(id === spot ? 1 : 0);
  expect(await db.evidence(leela.results)).toEqual(leela.results.map((id) => ({ id, n: 1, by: [ME] })));

  // and where the first of two is still signing (it holds the paper) when an answer is made to wait again, the second counts what is left
  // only once the paper is its own: it finds that answer, and does not sign the paper off around it
  await open(page, nila);
  const second = await heldPress(page, nila.sheet, () => signOff(page).click());
  const first = await sql.reserve();
  await first`begin`;
  await first`select pg_advisory_xact_lock(hashtextextended(${nila.sheet}::text, 0))`;
  const answered = sendPress(page, second);
  await expect.poll(async () => (await sql`select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted`)[0].n, { timeout: 20_000 }).toBeGreaterThan(0);
  await first`update item_result set status = 'needs_teacher' where id = ${nila.results[5]}`;
  await first`commit`;
  first.release();
  expect(await (await answered).text()).toContain("Answers are still left to judge on this paper; nothing was signed off.");
  expect(await states(nila)).toEqual(Array(6).fill("candidate"));
  expect((await db.evidence(nila.results)).map((e) => e.n)).toEqual(Array(6).fill(0));
});

test("Right or Wrong pressed on a page opened before another person's words is refused: nothing is judged, and the row is shown as it now stands", async ({ page }) => {
  const OTHER = "another.educator@cornerstone.test";
  const id = mira.results[6];
  await open(page, mira); // A's page: the sentence has no words yet
  await expect(reading(page, id)).toHaveValue("");
  // B says what the child wrote: the answer still waits for its mark, with B's words on it
  const res = await fetch(`http://127.0.0.1:${ENGINE_PORT}/capture/correct`, {
    method: "POST", headers: { "X-Engine-Key": process.env.E2E_ENGINE_KEY!, "content-type": "application/json" },
    body: JSON.stringify({ result_id: id, human_read: "the ones", by: OTHER }),
  });
  expect(res.ok).toBe(true);
  // A presses Right for an answer A has not seen the words of: refused, and the row is drawn again with them
  await mark(page, id, "right").click();
  await expect(reading(page, id)).toHaveValue("the ones");
  await expect(note(page, id)).toHaveText("changed since you opened this page: look again");
  expect(await db.said(id)).toEqual([{ human_read: "the ones", by: OTHER, judged: null }]);
  expect(await db.answer(id)).toMatchObject({ status: "needs_teacher", state: "candidate" });
  // looked at again, the same press is taken
  await mark(page, id, "right").click();
  await expect(chip(page, id)).toHaveText("Right");
  expect((await db.said(id)).map((r) => [r.by, r.judged])).toEqual([[OTHER, null], [ME, "correct"]]);
});

// The assessment's own "Sign it off" (the same sign-off, lib/sign-off.ts), where the paper changes hands in the middle of it.
test("a sign-off does not confirm a scan it did not check, and does not wait behind another: each is refused and nothing is written", async ({ page }) => {
  const signed = async (ids: string[]) => ({
    confirmed: (await sql<{ n: number }[]>`select count(*)::int as n from item_result where id = any(${ids}) and state = 'confirmed'`)[0].n,
    evidence: (await sql<{ n: number }[]>`select count(*)::int as n from evidence_event where item_result_id = any(${ids})`)[0].n,
  });
  const press = () => page.locator("tr", { hasText: "Omar" }).getByRole("button", { name: "Sign it off" }).click();
  const hook = (data: object) => page.request.post("/api/test-hooks", { data });
  const assessment = (await paperAt({ sheet: omar.sheet })).replace(/\/[^/]+$/, "");
  await page.goto(assessment);
  // the scan is read again after its pages were checked and before they are confirmed (the check is held up while it happens)
  let second: Made;
  try {
    await hook({ match: "/proof?page=", delayMs: 6000 });
    await page.request.get("/api/test-hooks"); // (the reads noted so far are set aside)
    const pressed = press();
    // once the sign-off is asking whose page it is, and held there, the scan is read again
    await expect.poll(async () => ((await (await page.request.get("/api/test-hooks")).json()) as { log: string[] }).log.some((l) => l.includes("/proof?page=")), { timeout: 15_000 }).toBe(true);
    second = await omarAgain();
    await pressed;
    await expect(page.getByRole("status").filter({ hasText: "nothing was signed off" })).toContainText("was read again while it was being signed off", { timeout: 20_000 });
  } finally {
    await hook({ match: "", delayMs: 0 });
  }
  expect(await signed([...omar.results, ...second.results])).toEqual({ confirmed: 0, evidence: 0 });
  // another person is signing the same paper off (they hold it): this press does not wait long, and says so
  const other = await sql.reserve();
  await other`begin`;
  try {
    await other`select pg_advisory_xact_lock(hashtextextended(${omar.sheet}::text, 0))`;
    await page.goto(assessment);
    await press();
    await expect(page.getByRole("status").filter({ hasText: "Someone else" })).toHaveText(/Someone else is signing this paper off: try again in a moment\./, { timeout: 20_000 });
    expect(await signed(second.results)).toEqual({ confirmed: 0, evidence: 0 });
  } finally {
    await other`commit`;
    other.release();
  }
  // left alone, the same press signs it off
  await page.goto(assessment);
  await press();
  await expect.poll(async () => (await signed(second.results)).confirmed).toBe(6);
  expect(await signed(omar.results)).toEqual({ confirmed: 0, evidence: 0 });
});
