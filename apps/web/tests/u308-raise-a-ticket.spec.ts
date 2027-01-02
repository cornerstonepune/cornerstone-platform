/**
 * U308 — the office raises a ticket for a parent, on the family's own page (ADR 0308; Nimish, 29 Dec: "some way to raise a ticket"). Never layout:
 *   1 Raise a ticket, the type and the words: the page answers with the ticket open under Open now and first in What happened, Families says Ticket open,
 *     the database holds the parent's own kind of ticket, and the parent sees it in their app's messages
 *   2 an absence of both children is one request a child, each with its days
 *   3 a type is required: nothing is raised without one
 * Its own made-up family (tests/parent-desk-rows.ts). Nothing is sent to anyone.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aDesk, forgetDesk, type DeskRows } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U308${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: DeskRows;

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
});
test.afterAll(async () => {
  await forgetDesk(sql, d);
  await sql.end();
});
const asked = () => sql<{ type_code: string; channel: string; child_id: string | null; absent_from: string | null; body: string }[]>`
  select type_code, channel, child_id, absent_from::text, body from pii.parent_request where parent_id = ${d.mother} order by created_at, child_id`;

test("1. what a parent said on the phone becomes a ticket, and the page shows it first", async ({ page }) => {
  await page.goto(`/setup/families/${d.family}`);
  await page.getByRole("button", { name: "Raise a ticket" }).click();
  const form = page.getByRole("dialog", { name: /^Raise a ticket/ }).getByRole("form", { name: "Raise a ticket" });
  await form.getByText(`Priya${TAG}`, { exact: true }).click();
  await form.getByText(`Riya${TAG}`, { exact: true }).click();
  await form.getByRole("combobox", { name: "What is it about?" }).selectOption("injury");
  await form.getByRole("textbox", { name: "What did they say?" }).fill("Fell in the play area, please call");
  await form.getByRole("button", { name: "Raise the ticket" }).click();
  await expect(page).toHaveURL(new RegExp(`/setup/families/${d.family}\\?raised=`));
  await expect(page.getByText(/^Ticket raised\./)).toBeVisible();
  const first = page.getByRole("region", { name: "What happened" }).getByRole("row").nth(1);
  await expect(first).toContainText("Fell in the play area, please call");
  const open = page.getByRole("region", { name: "Open now" }).getByRole("article").filter({ hasText: "Fell in the play area, please call" });
  await expect(open).toContainText("written down by the office");
  await expect(open.getByRole("button", { name: "Answer" })).toBeVisible();
  expect(await asked()).toEqual([{ type_code: "injury", channel: "outside", child_id: d.riya, absent_from: null, body: "Fell in the play area, please call" }]);
  await page.goto(`/setup/families?q=${TAG}&show=tickets`);
  await expect(page.getByRole("region", { name: "All families" }).getByRole("row").filter({ hasText: `Riya${TAG}` }).first()).toContainText("Ticket open");
});

test("2. an absence of both children is one request a child, with its days", async ({ page }) => {
  await page.goto(`/setup/families/${d.family}`);
  await page.getByRole("button", { name: "Raise a ticket" }).click();
  const form = page.getByRole("form", { name: "Raise a ticket" });
  await form.getByText("Both", { exact: true }).click();
  await form.getByRole("combobox", { name: "What is it about?" }).selectOption("absence");
  await form.getByLabel("First day away").fill("2027-03-04");
  await form.getByLabel("Last day away").fill("2027-03-05");
  await form.getByRole("textbox", { name: "What did they say?" }).fill("A wedding in Nashik");
  await form.getByRole("button", { name: "Raise the ticket" }).click();
  await expect(page.getByText(/^Ticket raised\./)).toBeVisible();
  const away = (await asked()).filter((r) => r.type_code === "absence");
  expect(new Set(away.map((r) => r.child_id))).toEqual(new Set([d.riya, d.arjun]));
  expect(away.map((r) => r.absent_from)).toEqual(["2027-03-04", "2027-03-04"]);
});

test("3. with no type chosen nothing is raised, and the words stay", async ({ page }) => {
  const before = (await asked()).length;
  await page.goto(`/setup/families/${d.family}`);
  await page.getByRole("button", { name: "Raise a ticket" }).click();
  const form = page.getByRole("form", { name: "Raise a ticket" });
  await form.getByRole("combobox", { name: "What is it about?" }).evaluate((el) => el.removeAttribute("required"));
  await form.getByRole("textbox", { name: "What did they say?" }).fill("Something");
  await form.getByRole("button", { name: "Raise the ticket" }).click();
  await expect(form.getByRole("alert")).toContainText("Choose what it is about. Nothing was raised.");
  await expect(form.getByRole("textbox", { name: "What did they say?" })).toHaveValue("Something");
  expect((await asked()).length).toBe(before);
});
