/**
 * U284: "The skill" on an assessment opens the skill set's own page. It went to /setup/skills/<skill set's code>, a page keyed by another
 * list's codes, so it said "could not be found" on every assessment (staging sweep, 22 Dec 2026).
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { assessmentSkillHref } from "../lib/skill-set-href";

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
test.afterAll(async () => sql.end());

test("The skill opens the skill set's own page, and an assessment on no one skill set has no such link", async ({ page }) => {
  const [set] = await sql<{ code: string }[]>`select code from skill order by code limit 1`;
  expect(assessmentSkillHref(set.code)).toBe(`/setup/skill-sets/${encodeURIComponent(set.code)}`);
  expect(assessmentSkillHref('areas:["x"]')).toBeNull();
  expect(assessmentSkillHref("3f0c2a52-8a2e-4b0e-9a55-0d4d7a3f1c11")).toBeNull();
  const res = await page.goto(assessmentSkillHref(set.code)!);
  expect(res?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(/could not be found/);
});
