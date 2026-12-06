/**
 * U145 — a child with no class yet (School-OS F1, ADR 0143 item 5: `engine family import` makes a new child with no class).
 * CI on PR 1034: with such a child active, the coordinator's Today threw `null.localeCompare` (the classes read from
 * `child_now where active` took the child's null section for a class). A child with no class is not a class: Today
 * opens as before and names no "null" class. Never layout.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aFamily, forgetFamily, type FamilyRows } from "./family-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U145N${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let f: FamilyRows;

test.beforeAll(async () => {
  f = await aFamily(sql, TAG);
});
test.afterAll(async () => {
  await forgetFamily(sql, f);
  await sql.end();
});

test("1. with an active child in no class, the coordinator's Today opens and names no null class @core", async ({ page }) => {
  const res = await page.goto("/my-day");
  expect(res?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("My day");
  await expect(page.getByText("This page could not load")).toHaveCount(0);
  await expect(page.getByText(/\bnull\b/)).toHaveCount(0);
});

