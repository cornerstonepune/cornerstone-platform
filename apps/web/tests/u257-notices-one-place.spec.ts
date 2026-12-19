/**
 * U257 — Notices and messages are one place (ADR 0257, Nimish 18 Dec 2026). Content only, never layout:
 *   1 Notices is a tab of Messages (ADR 0265: Parents, Staff, Notices); the coordinator's /messages lands on Parent questions
 *   2 a notice by email is kept as a draft, waits on its test in the one table, and carries its event's day
 *   3 Draft it for me says in words that AI drafting is not switched on while its prompt waits for its eval
 * Made-up rows only (tests/desk-rows.ts staff, tests/parent-desk-rows.ts family). Nothing is sent: a draft goes nowhere until it is tested and a founder approves.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { COORDINATOR, deskRows, signedIn } from "./desk-rows";
import { aDesk, forgetDesk, type DeskRows } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U257${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const TITLE = `Sports day ${TAG}`;
let d: DeskRows;
const DAY = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

test.beforeAll(async () => {
  await deskRows(sql);
  d = await aDesk(sql, TAG); // a family with children in K1 and G2, so a message reaches someone
});
test.afterAll(async () => {
  await forgetDesk(sql, d);
  await sql.end();
});

test("1. Notices is a tab of Messages, and /messages lands on the first tab the person holds", async ({ browser }) => {
  const ctx = await signedIn(browser, COORDINATOR.email);
  const page = await ctx.newPage();
  await page.goto("/messages");
  await expect(page).toHaveURL(/\/children\/parents$/); // ADR 0265: Parents is the first tab
  await page.goto("/notices");
  await expect(page.getByRole("heading", { level: 1, name: "Notices" })).toBeVisible();
  const tabs = page.locator("[data-messages-tabs]");
  await expect(tabs.getByRole("link", { name: "Notices" })).toHaveAttribute("aria-current", "page");
  await expect(tabs.getByRole("link", { name: /^Parents/ })).toBeVisible();
  await expect(tabs.getByRole("link", { name: "Messages" })).toHaveCount(0);
  await expect(tabs.getByRole("link", { name: "How we're doing" })).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: "Who it is for and how it goes" })).toContainText("Who it is for");
  await ctx.close();
});

test("2. a notice by email is kept as a draft, waits on its test, and keeps its event's day", async ({ browser }) => {
  const ctx = await signedIn(browser, COORDINATOR.email);
  const page = await ctx.newPage();
  await page.goto("/notices");
  await page.getByLabel("Title").fill(TITLE);
  await page.getByLabel("Words").fill("Dear parents,\n\nSports day is on the field. Children in **house colours**.");
  await page.getByLabel("Day of the event (optional)").fill(DAY);
  await page.locator("[data-way-pick]").getByText("Email", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);
  await page.getByRole("button", { name: "Save, then test" }).click();
  await expect(page).toHaveURL(/draft=/);
  const row = page.getByRole("row", { name: new RegExp(TITLE) });
  await expect(row).toContainText("send yourself the test");
  await expect(row.getByRole("button", { name: "Send a test" })).toBeVisible();
  const [m] = await sql<{ channels: string[]; on: string | null; state: string }[]>`
    select channels, audience ->> 'on' as on, state from parent_message where title = ${TITLE}`;
  expect(m).toEqual({ channels: ["email", "home"], on: DAY, state: "draft" });
  await ctx.close();
});

test("3. Draft it for me says AI drafting is not switched on yet", async ({ browser }) => {
  const ctx = await signedIn(browser, COORDINATOR.email);
  const page = await ctx.newPage();
  await page.goto("/notices");
  const ai = page.getByRole("region", { name: "Draft it for me" });
  await ai.getByLabel("Or type what it is about").fill("picnic for K2 on friday, bring a water bottle");
  await ai.getByRole("button", { name: "Draft it" }).click();
  await expect(ai).toContainText("not switched on yet");
  await expect(page.getByLabel("Title")).toHaveValue("");
  await ctx.close();
});
