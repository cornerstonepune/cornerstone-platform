/**
 * U260 — a member of staff's WhatsApp number on Staff (ADR 0260), where the morning note and urgent nudges go. Checks, never layout:
 *   1 the coordinator types a number with spaces; it is kept as +91 and ten digits, and the panel says it is not confirmed yet
 *   2 a number that is not a mobile number is refused in the database's words, and the kept one stays
 * A made-up person, their number taken off after.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aPerson } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const PERSON = { email: "u260-phone@cornerstone.test", name: "Farah Fennel", role: "educator" };
let id = "";

test.beforeAll(async () => {
  id = (await aPerson(sql, PERSON)).id;
  await sql`update pii.staff set phone = null, phone_ok_at = null where staff_id = ${id}`;
});
test.afterAll(async () => {
  await sql`update pii.staff set phone = null, phone_ok_at = null where staff_id = ${id}`;
  await sql.end();
});

const kept = async () => (await sql<{ phone: string | null }[]>`select phone from pii.staff where staff_id = ${id}`)[0]?.phone;

test("1. a number typed with spaces is kept as +91 and ten digits, not confirmed yet", async ({ page }) => {
  await page.goto(`/setup/staff?open=person:${id}&tab=phone`);
  const form = page.getByRole("form", { name: "WhatsApp number" });
  await form.getByLabel("WhatsApp number").fill("91234 00002");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("status")).toContainText("Saved: +919123400002");
  expect(await kept()).toBe("+919123400002");
});

test("2. a number that is not a mobile number is refused, and the kept one stays", async ({ page }) => {
  await page.goto(`/setup/staff?open=person:${id}&tab=phone`);
  const form = page.getByRole("form", { name: "WhatsApp number" });
  await expect(form).toContainText("Not confirmed yet");
  await form.getByLabel("WhatsApp number").fill("12345");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("status")).toContainText("not a mobile number");
  expect(await kept()).toBe("+919123400002");
});
