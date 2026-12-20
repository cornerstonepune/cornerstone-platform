/**
 * U266: the bar's search opens a page of the person's own menu by a word, and offers three jobs before anything is typed
 * (thread "Remap the console by role", B1b, 19 Dec 2026; lib/places.ts). Nothing typed leaves the browser for a page.
 *   1 focusing the empty box offers three jobs; one opens its page
 *   2 "absent" offers Attendance first, and Enter opens it
 *   3 a page the person's menu does not hold is never offered, and two letters are the least that match
 *   4 "who is absent today" lists the children marked away today in the person's classes, each opening the child
 *   5 a parent's name finds the family, opening the family page (for a person who holds Families)
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { placesFor, startersFor } from "../lib/places";
import { FAKE_CHILDREN } from "./fake-names";
import { aFamily, forgetFamily, type FamilyRows } from "./family-rows";
import { aClass } from "./rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U266${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const CLASS = `A${TAG.slice(4)}`;
const [AWAY, HERE] = FAKE_CHILDREN.slice(8, 10) as unknown as string[];
let kids: Record<string, string>;
let fam: FamilyRows;

test.beforeAll(async () => {
  kids = await aClass(sql, CLASS, "G2", [AWAY, HERE]);
  const [{ t }] = await sql<{ t: string }[]>`select tenant_id as t from child where id = ${kids[AWAY]}`;
  const zone = sql`(now() at time zone (select value #>> '{}' from config where key = 'school.time_zone'))::date`;
  for (const [who, status] of [[AWAY, "absent"], [HERE, "present"]] as const)
    await sql`insert into attendance (tenant_id, child_id, on_date, program, status) values (${t}, ${kids[who]}, ${zone}, 'Grade 2', ${status}) on conflict do nothing`;
  fam = await aFamily(sql, TAG.slice(4));
});
test.afterAll(async () => {
  await sql`delete from attendance where child_id in ${sql(Object.values(kids))}`;
  await sql`update child set active = false where id in ${sql(Object.values(kids))}`;
  await forgetFamily(sql, fam);
  await sql.end();
});

const box = (page: import("@playwright/test").Page) => page.getByRole("search", { name: "Find a child or paper" }).getByRole("combobox");

test("1. focusing the empty box offers three jobs; one opens its page", async ({ page }) => {
  await page.goto("/children");
  await box(page).click();
  const start = page.getByRole("listbox", { name: "Start here" });
  await expect(start.getByRole("option")).toHaveCount(3);
  await start.getByRole("option").first().getByRole("link").click();
  await expect(page).not.toHaveURL(/\/children$/);
  await expect(page.getByRole("listbox", { name: "Start here" })).toHaveCount(0);
});

test("2. 'absent' offers Attendance first, and Enter opens it", async ({ page }) => {
  await page.goto("/children");
  await box(page).fill("absent");
  const found = page.getByRole("listbox", { name: "Found" });
  await expect(found.getByRole("option").first()).toHaveText("Go to Attendance");
  await box(page).press("Enter");
  await page.waitForURL((u) => u.pathname === "/attendance");
});

test("3. only the person's own pages are offered, and two letters are the least that match", () => {
  const mine = [
    { href: "/attendance", label: "Attendance" },
    { href: "/timetable", label: "Timetable" },
  ];
  expect(placesFor(mine, "fees")).toEqual([]);
  expect(placesFor(mine, "a")).toEqual([]);
  expect(placesFor(mine, "Absent")).toEqual([{ href: "/attendance", label: "Attendance" }]);
  expect(placesFor(mine, "tomorrow")).toEqual([{ href: "/timetable", label: "Timetable" }]);
  expect(startersFor(mine).map((s) => s.href)).toEqual(["/attendance", "/timetable"]);
});

test("4. 'who is absent today' lists the children marked away today in the person's classes, each opening the child", async ({ page }) => {
  await page.goto("/children");
  await box(page).fill("who is absent today");
  const found = page.getByRole("listbox", { name: "Found" });
  const away = found.getByRole("option").filter({ hasText: AWAY });
  await expect(away).toContainText(`Away today · ${AWAY}`);
  await expect(found.getByRole("option").filter({ hasText: HERE })).toHaveCount(0);
  await away.getByRole("link").click();
  await page.waitForURL((u) => u.pathname === `/growth/${kids[AWAY]}`);
});

test("5. a parent's name finds the family, opening the family page", async ({ page }) => {
  await page.goto("/children");
  await box(page).fill(`Priya${TAG.slice(4)}`);
  const family = page.getByRole("listbox", { name: "Found" }).getByRole("option").filter({ hasText: /^Family · / });
  await expect(family).toHaveCount(1);
  await family.getByRole("link").click();
  await page.waitForURL((u) => u.pathname === `/setup/families/${fam.family}`);
});
