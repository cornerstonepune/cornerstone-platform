/**
 * U260 — Draft a playbook from last year's files (ADR 0260). Checks, never layout:
 *   1 a playbook keeper (the coordinator) opens the "Draft from last year's files" window on Work › Playbooks, chooses a made-up
 *     file, and is told in words that drafting is not switched on yet while the prompt waits for its eval; nothing is saved
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const EVENT = `U260 Draft ${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

test.afterAll(async () => {
  await sql`delete from playbook where name like ${`${EVENT}%`}`;
  await sql.end();
});

test("1. the dialog opens for a keeper and says drafting is not switched on yet", async ({ page }) => {
  await page.goto("/work/playbooks");
  await page.getByRole("button", { name: "Draft from last year's files" }).click();
  const box = page.getByRole("dialog", { name: "Draft from last year's files" });
  await box.getByLabel("Event").fill(EVENT);
  await box.locator("input[type=file]").setInputFiles({
    name: "annual-day-instructions.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Send the invitation to parents 14 days before. Facilities sets the stage the day before."),
  });
  await box.getByRole("button", { name: "Draft", exact: true }).click();
  await expect(box).toContainText("Drafting is not switched on yet");
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from playbook where name like ${`${EVENT}%`}`;
  expect(n).toBe(0);
});
