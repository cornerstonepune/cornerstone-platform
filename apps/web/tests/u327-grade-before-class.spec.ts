/**
 * U327 — a child just admitted has a grade before the office puts them in a class. Every page that lists children opens with such a child in the school, and
 * Reports names them "No class yet" (30 Dec 2026: the class's name was read as if it were always there, so one such child stopped the page for everyone).
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { signedInAs } from "./inventory-fixtures";

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const NAME = `Newkid${Date.now().toString(36).toUpperCase()}`;
let child = "";

test.beforeAll(async () => {
  const [t] = await sql<{ id: string }[]>`select id from tenant where slug = 'cornerstone-pune'`;
  [{ id: child }] = await sql<{ id: string }[]>`insert into child (tenant_id) values (${t.id}) returning id`;
  await sql`select test_fixture.place(${child}, 'G1')`;
  await sql`insert into pii.child (tenant_id, child_id, first_name) values (${t.id}, ${child}, ${NAME})`;
});
test.afterAll(async () => {
  await sql`update child set active = false where id = ${child}`;
  await sql.end();
});

test("a child with a grade and no class stops no page, and Reports says so", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await (await signedInAs(browser, "coordinator", { width: 1440, height: 900 })).newPage();
  for (const at of ["/my-day", "/children", "/children/assessments", "/attendance", "/setup/families", "/children/reports"]) {
    await page.goto(at);
    await expect(page.getByRole("heading", { level: 1 }).first(), at).toBeVisible();
    await expect(page.getByText("This page could not load"), at).toHaveCount(0);
  }
  await page.goto("/children/reports?class=No+class+yet");
  await expect(page.getByRole("row").filter({ hasText: NAME })).toContainText("No class yet");
});
