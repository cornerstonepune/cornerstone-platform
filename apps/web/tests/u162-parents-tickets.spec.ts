/**
 * U162 — SO-class-desk, /children/parents (ADR 0150; design/wireframes/SO-class-desk.html, approved 7 Dec 2026). Three checks,
 * never layout:
 *   1 an educator of K2 U162A sees that class's waiting chat, with the parent's name and the state in words, and no chat of
 *     another class
 *   2 sending an answer while DESK_SEND is off saves it as a note for staff, signed with the educator's name and class, and
 *     says "Sending to parents is not switched on yet"
 *   3 an educator who teaches no class today is told so, and sees no chat
 * Against the run's own Chatwoot (tests/fake-chatwoot.mjs) through the engine. The child's first name beside the parent is
 * #1120's, tested there. Rows and chats from tests/desk-rows.ts; all made up.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { chatwootCalls, deskRows, EDUCATOR, freshChats, MINE, NO_CLASS, signedIn } from "./desk-rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });

test.beforeAll(async () => {
  await deskRows(sql);
});
test.beforeEach(async () => {
  await freshChats();
});
test.afterAll(async () => {
  await sql.end();
});

test("1. an educator of K2 U162A sees that class's waiting parent and no other class's chat @core", async ({ browser }) => {
  const context = await signedIn(browser, EDUCATOR.email);
  const page = await context.newPage();
  await page.goto("/children/parents?show=all");
  await expect(page.getByRole("heading", { level: 1, name: "Parent questions" })).toBeVisible(); // ADR 0265: plain words
  const row = page.getByRole("row").filter({ hasText: "Finn Fox's mother" });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("waiting on us");
  await expect(row).toContainText("Will Finn need to make up the");
  await expect(page.getByText("Gus Goat's father")).toHaveCount(0);
  await expect(page.getByText("Words for the other class only")).toHaveCount(0);
  await expect(page.getByText("The fee receipt never came")).toHaveCount(0);
  await context.close();
});

test("2. Send while sending is off keeps the answer as a signed note for staff and says so @core", async ({ browser }) => {
  const context = await signedIn(browser, EDUCATOR.email);
  const page = await context.newPage();
  await page.goto(`/children/parents?t=${MINE}`);
  await expect(page.getByText("Will Finn need to make up the worksheet?").first()).toBeVisible();
  await page.getByRole("textbox", { name: "Your answer" }).fill("No need. We will go over it on Friday.");
  await page.getByRole("button", { name: /^Send to / }).click();
  await expect(page.getByText("Sending to parents is not switched on yet")).toBeVisible();
  const sent = (await chatwootCalls()).filter((c) => c.method === "POST" && c.path === `/conversations/${MINE}/messages`);
  expect(sent).toHaveLength(1);
  expect(sent[0].body.private).toBe(true);
  expect(String(sent[0].body.content)).toMatch(/^Asha \(.*U162A educator\)\nNo need\. We will go over it on Friday\.$/);
  await context.close();
});

test("3. an educator who teaches no class today is told so and sees no chat @core", async ({ browser }) => {
  const context = await signedIn(browser, NO_CLASS.email);
  const page = await context.newPage();
  await page.goto("/children/parents?show=all");
  await expect(page.getByText("You teach no class today")).toBeVisible();
  await expect(page.getByText("Finn Fox's mother")).toHaveCount(0);
  await context.close();
});
