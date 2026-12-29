/**
 * U258 — Message templates (ADR 0258, Nimish 18 Dec 2026: every message the system sends has a template you can see and set). Content
 * only, never layout:
 *   1 a founder sees each message's words beside what a parent sees, filled with a sample; an edit naming something it cannot fill is
 *     refused in words; a good edit is saved with who changed it, and the preview follows the words
 *   2 a coordinator reads the same words but cannot change them
 * The template row is put back as it was after the test. Nothing is sent.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { COORDINATOR, deskRows, signedIn } from "./desk-rows";
import { OWNER_NAME, anOwner } from "./owner";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U258${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const KEY = "message.fee_receipt.email";
let was: unknown;

test.beforeAll(async () => {
  await deskRows(sql);
  [{ value: was }] = await sql<{ value: unknown }[]>`select value from config where key = ${KEY} limit 1`;
});
test.afterAll(async () => {
  await sql`update config set value = ${sql.json(was as never)} where key = ${KEY}`;
  await sql.end();
});

/** The page is a list of messages; one opens to its words. */
const openTemplate = (page: Page, name: string) => page.locator(`details[aria-label="${name}"] > summary`).click();

test("1. a founder edits the receipt email beside what a parent sees, and an edit naming what it cannot fill is refused", async ({ browser }) => {
  const { context, page } = await anOwner(sql, browser, TAG);
  await page.goto("/notices/templates");
  await expect(page.getByRole("heading", { level: 1, name: "Message templates" })).toBeVisible();
  await expect(page.locator("[data-notice-tabs]").getByRole("link", { name: "Message templates" })).toHaveAttribute("aria-current", "page");
  const t = page.locator('[data-template="fee_receipt.email"]');
  const seen = t.getByRole("figure", { name: "What a parent sees: Fee receipt" });
  await openTemplate(page, "Fee receipt by Email");
  await expect(seen).toContainText("Fee receipt CS/26-27/0012 · Cornerstone School");
  await expect(seen).toContainText("Dear Asha,");
  await expect(page.locator('[data-template="fee_reminder.whatsapp"]')).toContainText("gentle reminder");
  const subject = t.getByLabel("Subject");
  await subject.fill("Your fee receipt for {child}");
  await expect(t).toContainText("{child} is not something this message can fill in.");
  await expect(t.getByRole("button", { name: "Save the words" })).toBeDisabled();
  await subject.fill("Receipt {receipt} from {school}");
  await expect(seen).toContainText("Receipt CS/26-27/0012 from Cornerstone School");
  await t.getByRole("button", { name: "Save the words" }).click();
  await expect(t).toContainText("Saved. The next message sent uses these words.");
  const [row] = await sql<{ subject: string; by: string }[]>`select value->>'subject' as subject, value->>'changed_by' as by from config where key = ${KEY} limit 1`;
  expect(row).toEqual({ subject: "Receipt {receipt} from {school}", by: OWNER_NAME });
  await context.close();
});

test("2. a coordinator reads the words but cannot change them", async ({ browser }) => {
  const ctx = await signedIn(browser, COORDINATOR.email);
  const page = await ctx.newPage();
  await page.goto("/notices/templates");
  const t = page.locator('[data-template="fee_receipt.whatsapp"]');
  await expect(t).toContainText("Only a founder (Owner) changes these words.");
  await openTemplate(page, "Fee receipt by WhatsApp");
  await expect(t.getByLabel("Words")).toHaveAttribute("readonly", "");
  await expect(t.getByRole("button", { name: "Save the words" })).toHaveCount(0);
  await ctx.close();
});
