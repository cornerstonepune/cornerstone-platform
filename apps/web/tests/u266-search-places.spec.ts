/**
 * U266: the bar's search opens a page of the person's own menu by a word, and offers three jobs before anything is typed
 * (thread "Remap the console by role", B1b, 19 Dec 2026; lib/places.ts). Nothing typed leaves the browser for a page.
 *   1 focusing the empty box offers three jobs; one opens its page
 *   2 "absent" offers Attendance first, and Enter opens it
 *   3 a page the person's menu does not hold is never offered, and two letters are the least that match
 */
import { expect, test } from "@playwright/test";
import { placesFor, startersFor } from "../lib/places";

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
