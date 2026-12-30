/** The class and the child's own card count the same things (docs/figures.md, ADR 0330): a skill of two parts is one skill in the class's
 *  topics as on the child's page, and the card's bar is every signed-off answer, saying how many are on a skill the class has not been
 *  taught. Live, 30 Dec 2026: one child was "5 secure" in the class and 4 on their page; the bar said 64 answers under a line of 69. */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aClass } from "./rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "U309-TEST";
let id = "";
let classId = "";
const answers: [string, string, number][] = [
  ["NUM.OPS.05", "R16", 9], // the two parts of one skill
  ["NUM.PRB.03", "R16", 9],
  ["NUM.OPS.03", "R41", 1], // taught in no class
];
test.beforeAll(async () => {
  id = (await aClass(sql, SECTION, "G2", ["Asha"])).Asha;
  [{ id: classId }] = await sql<{ id: string }[]>`select id from school_class where label = ${SECTION} limit 1`;
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from evidence_event where child_id = ${id}`;
  if (!n)
    for (const [skill, rung, times] of answers)
      await sql`
        insert into evidence_event (tenant_id, child_id, skill_code, rung_code, correct, misconception_codes, channel, observed_at, confirmed_by)
        select c.tenant_id, c.id, ${skill}, ${rung}, true, '{}', 'item', now(), 'e2e' from child_now c, generate_series(1, ${times}) where c.id = ${id}`;
  await sql`select rebuild_child_skill_state(${id}::uuid)`;
});
test.afterAll(async () => {
  await sql`delete from child_skill_state where child_id = ${id}`;
  await sql.end();
});

test("a skill of two parts is one skill in the class's topics", async ({ page }) => {
  const [{ parts, topic }] = await sql<{ parts: number; topic: string }[]>`
    select count(*)::int as parts, min(k.topic_code) as topic from child_skill_state s join skill k on k.rung_code = s.rung_code
    where s.child_id = ${id} and s.rung_code = 'R16' and s.n_events > 0`;
  expect(parts).toBe(2);
  await page.goto(`/children/${classId}?view=matrix`);
  const cell = page.locator(`tr[data-child="${id}"] td[data-topic="${topic}"]`);
  await expect(cell).toHaveText(/^\D*1 secure$/);
});

test("the card's bar is every signed-off answer, and says which are on skills not taught yet", async ({ page }) => {
  await page.goto(`/growth/${id}/report`);
  await expect(page.getByRole("region", { name: "Every answer" })).toContainText("of 19 answers, 1 on skills not taught yet");
});
