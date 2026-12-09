/**
 * U145, hidden — a line of the exceptions list is never marked dealt with without the office's note; the parent's full phone
 * shows to the office on the list (ADR 0187 item 6, which replaced ADR 0143's mask), and an educator's refused page holds no number.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aFamily, forgetFamily, type FamilyRows } from "../family-rows";
import { signedInAs } from "../inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U145H${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let f: FamilyRows;

test.beforeAll(async () => {
  f = await aFamily(sql, TAG);
});
test.afterAll(async () => {
  await forgetFamily(sql, f);
  await sql.end();
});

test("Mark dealt with with an empty note is refused and the line stays open", async ({ page }) => {
  await page.goto(`/setup/families?q=${TAG}`);
  const line = page.getByRole("region", { name: "Not in the school record" }).getByRole("row").filter({ hasText: `Aarav${TAG}` });
  const note = line.getByRole("textbox", { name: "Note" });
  await note.evaluate((el) => el.removeAttribute("required"));
  await note.fill("  ");
  await line.getByRole("button", { name: "Mark dealt with" }).click();
  await expect(page.getByRole("region", { name: "Not in the school record" }).getByText(`Aarav${TAG}`)).toBeVisible();
  const [row] = await sql<{ resolved_at: string | null }[]>`select resolved_at::text from pii.family_exception where id = ${f.exception}`;
  expect(row.resolved_at).toBeNull();
});

test("the office sees the parent's full phone on the list; an educator's refused page holds no number", async ({ page, browser }) => {
  await page.goto(`/setup/families?q=${TAG}`);
  await expect(page.getByRole("region", { name: "All families" })).toContainText(f.phone.slice(-6));
  const context = await signedInAs(browser, "educator", { width: 1280, height: 800 });
  const other = await context.newPage();
  await other.goto(`/setup/families?q=${TAG}`);
  expect(await other.content()).not.toContain(f.phone);
  await context.close();
});
