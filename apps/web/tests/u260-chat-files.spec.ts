/**
 * U260 — files in Work › Chat (ADR 0260). Checks, never layout:
 *   1 a small PNG made here is attached and sent with words: the message shows the picture, and the database holds the file against the message
 *   2 the file route gives back the very bytes as a PNG to the signed-in coordinator, and "not found" for an id that is not a file
 *   3 a PDF is shown as a named link with its size, and a file already sent cannot be attached to a second message (the database refuses)
 * Made-up person (docs/frontend/wireframes/fake-names.json), their chat, messages and files taken out after.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aPerson } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U260F${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
const FRIEND = { email: "u260-files-farah@cornerstone.test", name: "Farah Fennel", role: "coordinator" };
// a 1x1 PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHbq8MwAAAABJRU5ErkJggg==", "base64");
const PDF = Buffer.from(`%PDF-1.4\n% ${TAG}\n%%EOF\n`);
let friend = "";
let thread = "";

test.beforeAll(async () => {
  friend = (await aPerson(sql, FRIEND)).id;
});
test.afterAll(async () => {
  const threads = sql`(select id from chat_thread where id = ${thread || null}::uuid or direct_key like ${`%${friend}%`})`;
  await sql`delete from chat_file where thread_id in ${threads}`;
  await sql`delete from chat_message where thread_id in ${threads}`;
  await sql`delete from chat_member where thread_id in ${threads}`;
  await sql`delete from chat_thread where id in ${threads}`;
  await sql.end();
});

const filesOf = () => sql<{ id: string; name: string; mime: string; sent: boolean }[]>`select id::text, name, mime, message_id is not null as sent from chat_file where thread_id = ${thread}::uuid order by created_at`;

test("1. a small PNG is attached and sent: the message shows it and the database keeps it against the message", async ({ page }) => {
  await page.goto("/work/chat");
  await page.getByRole("button", { name: "New chat" }).click();
  const box = page.getByRole("dialog", { name: "New chat" });
  await box.getByLabel("Who do you want to talk to?").selectOption(friend);
  await box.getByRole("button", { name: "Open chat" }).click();
  await page.waitForURL(/\/work\/chat\?t=[0-9a-f-]{36}/);
  thread = new URL(page.url()).searchParams.get("t")!;
  await page.locator("input[data-attach]").setInputFiles({ name: "board.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByRole("list", { name: "Files to send" })).toContainText("board.png");
  await page.getByLabel("Message", { exact: true }).fill(`${TAG} the board`);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const lines = page.getByRole("list", { name: /Messages in/ });
  await expect(lines).toContainText(`${TAG} the board`);
  await expect(lines.getByRole("img", { name: "board.png" })).toBeVisible();
  const [f] = await filesOf();
  expect(f).toMatchObject({ name: "board.png", mime: "image/png", sent: true });
  const [m] = await sql<{ files: { file_id: string; name: string }[] }[]>`select files from chat_message where thread_id = ${thread}::uuid and body like ${`${TAG}%`}`;
  expect(m.files[0]).toMatchObject({ file_id: f.id, name: "board.png" });
});

test("2. the file route gives back the very bytes as a PNG, and not found for anything else", async ({ page }) => {
  const [f] = await filesOf();
  const r = await page.request.get(`/work/chat/file?f=${f.id}`);
  expect(r.status()).toBe(200);
  expect(r.headers()["content-type"]).toContain("image/png");
  expect((await r.body()).equals(PNG)).toBe(true);
  expect((await page.request.get("/work/chat/file?f=00000000-0000-4000-8000-000000000000")).status()).toBe(404);
  expect((await page.request.get("/work/chat/file?f=nope")).status()).toBe(404);
});

test("3. a PDF shows as a named link with its size, and a file already sent cannot be sent again", async ({ page }) => {
  await page.goto(`/work/chat?t=${thread}`);
  await page.waitForLoadState("networkidle"); // the picker's handler is attached once the page is live
  await page.locator("input[data-attach]").setInputFiles({ name: "plan.pdf", mimeType: "application/pdf", buffer: PDF });
  await expect(page.getByRole("list", { name: "Files to send" })).toContainText("plan.pdf");
  await page.getByLabel("Message", { exact: true }).fill(`${TAG} the plan`);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("link", { name: /plan\.pdf \(\d+ KB\)/ })).toBeVisible();
  // the first file, already part of a message, is refused when offered again
  const [sent] = await filesOf();
  const refused = await sql
    .begin(async (tx) => {
      await tx`select set_config('app.staff_id', ${friend}, true)`;
      await tx`select public.chat_send(${thread}::uuid, 'x', ${JSON.stringify([{ file_id: sent.id }])}::jsonb, '{}'::uuid[], ${`${TAG}-x`})`;
    })
    .then(
      () => "made",
      (e: Error) => e.message,
    );
  expect(refused).not.toBe("made");
});
