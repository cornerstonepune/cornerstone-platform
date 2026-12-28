/**
 * U305 — the page a parent sees before pressing "Open my family's page" promises only what the school has switched on
 * (config `parent.pages_off`). Never layout.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { signedOut } from "./parent-desk-rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const off = (parts: string[]) => sql`update config set value = ${sql.json(parts)} where key = 'parent.pages_off'`;
test.afterAll(async () => {
  await off([]);
  await sql.end();
});

for (const [parts, words] of [
  [["messages", "progress", "timetable"], "Fees and daycare for your children, all together."],
  [["messages"], "Fees, daycare, timetable and progress for your children, all together."],
  [[], "Fees, daycare, timetable, progress and messages for your children, all together."],
] as const) {
  test(`off: ${parts.join(", ") || "nothing"}`, async ({ browser }) => {
    await off([...parts]);
    const nobody = await signedOut(browser);
    const page = await nobody.newPage();
    await page.goto("/login/parent");
    await expect(page.getByText(words)).toBeVisible();
    await nobody.close();
  });
}
