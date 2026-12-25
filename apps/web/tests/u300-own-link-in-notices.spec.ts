/**
 * U300 — a notice carries each parent's own link (ADR 0300). Never layout.
 *   1 with a parent's own link in the words, the notice goes by email only, and is kept with the place for the link, not a link
 *   2 a slip in curly brackets is refused in words
 *   3 the engine's door gives nothing without its key, or for a send that is not waiting; for one that is, the link opens that family's page
 * Made-up rows only (tests/parent-desk-rows.ts). Nothing is sent: the test has no mail, and plays the engine's question itself.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aDesk, forgetDesk, signedOut, type DeskRows } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U300${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const TITLE = `Your own link ${TAG}`;
let d: DeskRows;

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
});
test.afterAll(async () => {
  await sql`delete from parent_wa_link where parent_id = ${d.mother}`;
  await forgetDesk(sql, d);
  await sql.end();
});

test("1. the words take a parent's name and own link, by email only", async ({ page }) => {
  await page.goto("/notices");
  await page.getByLabel("Title").fill(TITLE);
  const words = page.getByLabel("Words", { exact: true });
  await words.fill("Hello ");
  await page.getByRole("button", { name: "Parent’s name" }).click();
  await words.press("End");
  await words.pressSequentially(", your link: ");
  await page.getByRole("button", { name: "Parent’s own link" }).click();
  await expect(words).toHaveValue("Hello {parent}, your link: {link}");
  await expect(page.getByRole("checkbox", { name: "Email" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "WhatsApp" })).toBeDisabled();
  await page.getByText("What parents see").click();
  await expect(page.locator("[data-preview]")).toContainText("Hello Priya, your link: https://");
  await page.getByRole("button", { name: "Save, then test" }).click();
  await expect(page).toHaveURL(/draft=/);
  const [m] = await sql<{ channels: string[]; body: string }[]>`select channels, body from parent_message where title = ${TITLE}`;
  expect(m).toEqual({ channels: ["email"], body: "Hello {parent}, your link: {link}" });
});

test("2. a slip in curly brackets is refused", async ({ page }) => {
  await page.goto("/notices");
  await page.getByLabel("Title").fill(`Slip ${TAG}`);
  await page.getByLabel("Words", { exact: true }).fill("Hello {parent}, your link: {links}");
  await page.getByRole("button", { name: "Save, then test" }).click();
  await expect(page.getByText("{links} would go out as typed")).toBeVisible();
});

test("3. the engine's door gives a link only to the engine, for an email that waits", async ({ browser }) => {
  const context = await signedOut(browser);
  const ask = (send: string | null, key = process.env.E2E_ENGINE_KEY!) => context.request.post("/api/own-link", { data: { send }, headers: key ? { "x-engine-key": key } : {} });
  const [{ message }] = await sql<{ message: string }[]>`select id as message from parent_message where title = ${TITLE}`;
  const [{ id }] = await sql<{ id: string }[]>`
    insert into parent_message_send (tenant_id, message_id, family_id, parent_id, channel)
    values (${d.tenant}, ${message}, ${d.family}, ${d.mother}, 'email') returning id`;
  expect((await ask(id, "")).status()).toBe(401);
  expect((await ask(id, "wrong")).status()).toBe(401);
  expect((await ask(id)).status()).toBe(404); // still a draft: no Owner approved it
  await sql`update parent_message set tested_at = now(), tested_by = created_by, approved_at = now(), approved_by = created_by, state = 'sending' where id = ${message}`;
  const phone = await context.newPage();
  const sample = (await (await ask(null)).json()) as { link: string };
  await phone.goto(sample.link);
  await expect(phone).toHaveURL(/\/login\/parent/);
  const { link } = (await (await ask(id)).json()) as { link: string };
  await phone.goto(link);
  await phone.getByRole("button", { name: "Open my family's page" }).click();
  await expect(phone).toHaveURL(/\/parent$/);
  await expect(phone.getByText(`Riya${TAG}`).first()).toBeVisible();
  await sql`update parent_message_send set state = 'sent', sent_at = now() where id = ${id}`;
  expect((await ask(id)).status()).toBe(404); // gone: it is not given twice
  await sql`update parent_message set state = 'sent' where id = ${message}`;
  await context.close();
});
