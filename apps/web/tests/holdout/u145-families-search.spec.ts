/**
 * U145, hidden — a search on Families reads only the names it shows (ADR 0143 item 18, issue #1041): the children of a family
 * the search does not show are never read (`read_pii_child`) nor found (`find_child`) in the access log; the family it finds is.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aFamily, forgetFamily, type FamilyRows } from "../family-rows";
import { inventoryRows } from "../inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const RAND = Math.random().toString(36).slice(2, 5).toUpperCase();
const TAG = `U145S${RAND}`;
const OTHER = `U145T${RAND}`; // never holds TAG, so a search for TAG cannot find it
let f: FamilyRows;
let other: FamilyRows;

test.beforeAll(async () => {
  await inventoryRows(sql); // this year and the school's rows, whichever spec runs first
  f = await aFamily(sql, TAG);
  other = await aFamily(sql, OTHER);
});
test.afterAll(async () => {
  await forgetFamily(sql, f);
  await forgetFamily(sql, other);
  await sql.end();
});

const logged = async (kids: string[], since: string) =>
  (
    await sql<{ n: number }[]>`
      select count(*)::int as n from access_log
      where child_id in ${sql(kids)} and occurred_at >= ${since}::timestamptz and action in ('read_pii_child', 'find_child')`
  )[0].n;

test("a search for one child reads that family's names and no other family's", async ({ page }) => {
  const [{ since }] = await sql<{ since: string }[]>`select now()::text as since`;
  await page.goto(`/setup/families?q=${encodeURIComponent(`Riya${TAG}`)}`);
  const all = page.getByRole("region", { name: "All families" });
  await expect(all).toContainText(`Riya${TAG}`);
  await expect(all).not.toContainText(`Riya${OTHER}`);
  expect(await logged([f.riya], since)).toBeGreaterThan(0);
  expect(await logged([other.riya, other.arjun], since)).toBe(0);
});
