/**
 * M5d: the website draws every kind of × and ÷ question the bank holds (goals/md5d-every-kind-draws.yaml). For every
 * skill set of ×, ÷ and both, and every kind of question it has, its topic switched on as an educator's word would
 * switch it, the Question bank lists its questions: each shows its numbers — written, or drawn in a picture whose label
 * says them (a tally, rows of dots, a grid) — never "undefined", "NaN", "null" or a code; and the kind under it has a name
 * in the school's words (the Kind filter went on 17 Dec 2026; the name stays). The topics are put back as they were.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aClass } from "./rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const BROKEN = /\bundefined\b|\bNaN\b|\bnull\b|\[object Object\]/;
const CODE = /\bM_[A-Z_]+\b|\b[A-Z]{2,}\.[A-Z0-9_.]+\b/;

// A topic switched on is taught in each class that has not said otherwise (`skill_taught_in`), so its questions show
// only where a class is on the roll: the class is this spec's own, as a fresh copy has none (`bin/testdb fresh`).
test.beforeAll(async () => {
  await aClass(sql, "M5-TEST", "G2", ["Asha"]);
});

test.afterAll(async () => {
  await sql.end();
});

test("every kind of × and ÷ question the bank holds is drawn with its numbers, in the school's words", async ({ page }) => {
  test.setTimeout(600_000);
  const pairs = await sql<{ set: string; fmt: string }[]>`
    select distinct skill_set_code as set, fmt from item
    where status = 'active' and split_part(skill_set_code, '.', 1) in ('MUL', 'DIV', 'MD') order by 1, 2`;
  expect(pairs.length, "the bank holds × and ÷ questions").toBeGreaterThan(0);
  const skills = await sql<{ code: string; taught: boolean }[]>`
    select distinct s.code, s.taught from skill s
    where split_part(s.code, '.', 1) in ('MUL', 'DIV', 'MD')`;
  await sql`update skill set taught = true where code = any(${skills.map((t) => t.code)})`;
  // each kind's name in the school's words (`question_type.words`): the name the question must show under it
  const named = new Map<string, Set<string>>();
  for (const t of await sql<{ fmt: string; words: string }[]>`select fmt, words from question_type`) named.set(t.fmt, (named.get(t.fmt) ?? new Set()).add(t.words));
  const wrong: string[] = [];
  try {
    for (const { set, fmt } of pairs) {
      await page.goto(`/library?set=${set}&fmt=${fmt}#questions`);
      // read once the page has streamed in, not at its frame
      await expect(page.locator("#questions")).toBeVisible();
      const rows = page.locator("#questions table tbody tr");
      // the newest eight of each kind, as the page showed before it listed 200 (17 Dec 2026)
      const n = Math.min(await rows.count(), 8);
      if (!n) wrong.push(`${set} ${fmt}: no question listed`);
      for (let i = 0; i < n; i++) {
        const cell = rows.nth(i).locator("td").first();
        const labels = await cell.locator("[aria-label]").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
        const shown = `${await cell.innerText()} ${labels.join(" ")}`;
        const said = shown.slice(0, 80);
        // the kind under each question is in the school's words (Nimish, 17 Dec 2026: the bank lost its Kind filter, the name stays on
        // the question): a kind with none is shown as its code's words, `kindWords`' last resort
        const kind = (await cell.locator("[data-kind]").innerText()).trim();
        if (!named.get(fmt)?.has(kind)) wrong.push(`${set} ${fmt}: no name in the school's words (shown "${kind}")`);
        if (!/\d/.test(shown)) wrong.push(`${set} ${fmt}: a question with no number — ${said}`);
        if (BROKEN.test(shown)) wrong.push(`${set} ${fmt}: "${shown.match(BROKEN)![0]}" — ${said}`);
        if (CODE.test(shown)) wrong.push(`${set} ${fmt}: a code, ${shown.match(CODE)![0]}`);
      }
    }
  } finally {
    for (const t of skills) await sql`update skill set taught = ${t.taught} where code = ${t.code}`;
  }
  expect([...new Set(wrong)], "every × ÷ question drawn with its numbers").toEqual([]);
});
