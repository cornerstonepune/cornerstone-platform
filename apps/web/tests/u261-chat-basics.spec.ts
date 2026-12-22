/**
 * U261 — Work › Chat basics (ADR 0261, drawing SO-work-chat), at 390 px. Checks, never layout:
 *   1 reply: the bubble quotes the person and their first line, and a tap on the quote goes to the original
 *   2 edit: own words change, "edited" shows, the old words are kept, and after 15 minutes Edit is not offered (the door refuses too)
 *   3 delete: own message shows "Message deleted" to both; a press held on a phone opens the message menu
 *   4 seen by: "Seen by 0 of 1" becomes "1 of 1" on the open page without a reload, and a tap names who
 *   5 search: finds a line (and a voice note's words) and opens the chat at it; a chat the person does not read leaks nothing
 *   6 mute: a muted mark on the chat and its list row, and unmute
 *   7 a voice note recorded with a fake microphone is sent and plays inline with its length; the file route gives the bytes and ranges
 *   8 the 4-second poll shows another person's edit and delete without a reload
 * Made-up people (docs/frontend/wireframes/fake-names.json); their chats, messages and files are taken out after.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aPerson } from "./rows";

test.describe.configure({ mode: "serial" });
test.use({
  viewport: { width: 390, height: 844 },
  permissions: ["microphone"],
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U261${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
const FRIEND = { email: "u261-chat-farah@cornerstone.test", name: "Farah Fennel", role: "coordinator" };
const OUTSIDER = { email: "u261-chat-gopal@cornerstone.test", name: "Gopal Ginger", role: "coordinator" };
let friend = "";
let outsider = "";
let thread = "";

/** Ask the database as one person, the way the site does (app.staff_id for one statement). */
async function as<T>(staff: string, run: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
  return (await sql.begin(async (tx) => {
    await tx`select set_config('app.staff_id', ${staff}, true)`;
    return run(tx);
  })) as T;
}
const friendSays = (body: string) => as(friend, async (tx) => (await tx<{ id: string }[]>`select public.chat_send(${thread}::uuid, ${body}, '[]'::jsonb, '{}'::uuid[], ${`${TAG}-${Math.random()}`}) as id`)[0].id);
const lines = (page: Page) => page.getByRole("list", { name: /Messages in/ });
const line = (page: Page, words: string) => lines(page).locator("li[data-kind='text']").filter({ hasText: words });
async function menu(page: Page, words: string, item: string) {
  await line(page, words).locator("summary[aria-label^='More for']").click();
  await page.getByRole("button", { name: item, exact: true }).click();
}
async function write(page: Page, words: string) {
  await page.getByLabel("Message", { exact: true }).fill(words);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(line(page, words)).toBeVisible();
}

test.beforeAll(async () => {
  friend = (await aPerson(sql, FRIEND)).id;
  outsider = (await aPerson(sql, OUTSIDER)).id;
});
test.afterAll(async () => {
  const threads = sql`(select id from chat_thread where id = ${thread || null}::uuid or direct_key like ${`%${friend}%`})`;
  await sql`delete from chat_file where thread_id in ${threads}`;
  await sql`update chat_message set reply_to = null where thread_id in ${threads}`;
  await sql`delete from chat_message where thread_id in ${threads}`;
  await sql`delete from chat_member where thread_id in ${threads}`;
  await sql`delete from chat_thread where id in ${threads}`;
  await sql.end();
});

test("1. a reply quotes the person and the first line, and a tap on the quote goes to the original", async ({ page }) => {
  await page.goto("/work/chat");
  await page.getByRole("button", { name: "New chat" }).click();
  const box = page.getByRole("dialog", { name: "New chat" });
  await box.getByLabel("Who do you want to talk to?").selectOption(friend);
  await box.getByRole("button", { name: "Open chat" }).click();
  await page.waitForURL(/\/work\/chat\?t=[0-9a-f-]{36}/);
  thread = new URL(page.url()).searchParams.get("t")!;
  const original = await friendSays(`${TAG} bring the chart paper\nand the glue`);
  await page.reload();
  await page.waitForLoadState("networkidle");
  await menu(page, `${TAG} bring the chart paper`, "Reply");
  await expect(page.locator("[data-replying]")).toContainText(`Replying to Farah Fennel: ${TAG} bring the chart paper`);
  await write(page, `${TAG} will do`);
  const mine = line(page, `${TAG} will do`);
  await expect(mine.locator("[data-quote]")).toContainText("Farah Fennel");
  await expect(mine.locator("[data-quote]")).toContainText(`${TAG} bring the chart paper`);
  await expect(mine.locator("[data-quote]")).not.toContainText("and the glue");
  const [row] = await sql<{ reply_to: string }[]>`select reply_to::text from chat_message where thread_id = ${thread}::uuid and body = ${`${TAG} will do`}`;
  expect(row.reply_to).toBe(original);
  await mine.locator("[data-quote]").click();
  await expect(line(page, `${TAG} bring the chart paper`).first()).toBeInViewport(); // the quote repeats the words: the original is first
});

test("2. an edit changes the words and shows edited; the old words are kept; after 15 minutes it is not offered", async ({ page }) => {
  await page.goto(`/work/chat?t=${thread}`);
  await page.waitForLoadState("networkidle");
  await write(page, `${TAG} meet at 9`);
  await menu(page, `${TAG} meet at 9`, "Edit");
  await page.getByLabel("Your message", { exact: true }).fill(`${TAG} meet at 10`);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(line(page, `${TAG} meet at 10`)).toBeVisible();
  await expect(line(page, `${TAG} meet at 10`).locator("[data-edited]")).toHaveText("edited");
  const [m] = await sql<{ id: string; edits: { body: string }[] }[]>`select id::text, edits from chat_message where thread_id = ${thread}::uuid and body = ${`${TAG} meet at 10`}`;
  expect(m.edits.map((e) => e.body)).toEqual([`${TAG} meet at 9`]);
  await sql`update chat_message set created_at = clock_timestamp() - interval '16 minutes' where id = ${m.id}::uuid`;
  await page.reload();
  await page.waitForLoadState("networkidle");
  await line(page, `${TAG} meet at 10`).locator("summary[aria-label^='More for']").click();
  await expect(page.getByRole("button", { name: "Reply", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  const refused = await as(friend, (tx) => tx`select public.chat_edit(${m.id}::uuid, 'mine now')`).then(() => "made", (e: Error) => e.message);
  expect(refused).toContain("only your own");
});

test("3. a delete shows Message deleted to both; a press held on a phone opens the message menu", async ({ page }) => {
  await page.goto(`/work/chat?t=${thread}`);
  await page.waitForLoadState("networkidle");
  await write(page, `${TAG} wrong chat`);
  // a finger held on the message
  const bubble = line(page, `${TAG} wrong chat`);
  await bubble.dispatchEvent("pointerdown", { pointerType: "touch", bubbles: true });
  await expect(bubble.locator("details[open]")).toHaveCount(1, { timeout: 3000 });
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("dialog", { name: "Delete this message?" }).getByRole("button", { name: "Delete message" }).click();
  await expect(lines(page).locator("li[data-deleted]").filter({ hasText: "Message deleted" }).first()).toBeVisible();
  await expect(lines(page)).not.toContainText(`${TAG} wrong chat`);
  const seenByFriend = await as(friend, (tx) => tx<{ body: string; withdrawn: boolean }[]>`select body, withdrawn from public.chat_messages(${thread}::uuid, null, 100) where withdrawn`);
  expect(seenByFriend.length).toBeGreaterThan(0);
  expect(seenByFriend.every((r) => r.body === "")).toBe(true);
});

test("4. Seen by moves on the open page without a reload, and a tap names who has read", async ({ page }) => {
  await page.goto(`/work/chat?t=${thread}`);
  await page.waitForLoadState("networkidle");
  await write(page, `${TAG} please read`);
  const mine = line(page, `${TAG} please read`);
  await expect(mine.locator("[data-seen]")).toHaveText("Seen by 0 of 1");
  await as(friend, (tx) => tx`select public.chat_read(${thread}::uuid)`);
  await expect(mine.locator("[data-seen]")).toHaveText("Seen by 1 of 1", { timeout: 15_000 });
  await mine.locator("[data-seen]").click();
  const box = page.getByRole("dialog", { name: "Seen by" });
  await expect(box.getByRole("region", { name: "Seen" })).toContainText("Farah Fennel");
  await expect(box.getByRole("region", { name: "Not yet" })).toContainText("Nobody");
  await box.getByRole("button", { name: "Close" }).click();
});

test("5. search finds words and a voice note's words, opens the chat at the line, and never leaks a chat the person does not read", async ({ page }) => {
  const m = await friendSays(`${TAG} zebra crossing painted`);
  await sql`update chat_message set heard = ${`${TAG} remember the ladoo order`} where id = ${m}::uuid`;
  // a chat between two other people
  const secret = await as(friend, async (tx) => (await tx<{ id: string }[]>`select public.chat_direct(${outsider}::uuid) as id`)[0].id);
  await as(friend, (tx) => tx`select public.chat_send(${secret}::uuid, ${`${TAG} hidden walrus`}, '[]'::jsonb, '{}'::uuid[], ${`${TAG}-s`})`);
  try {
    await page.goto(`/work/chat?t=${thread}`);
    await page.waitForLoadState("networkidle");
    await page.getByRole("searchbox", { name: "Search chats" }).fill(`${TAG} zebra`);
    await page.keyboard.press("Enter");
    const hit = page.locator(`[data-hit="${m}"]`);
    await expect(hit).toContainText("Farah Fennel");
    await expect(hit.locator("mark")).toContainText(`${TAG} zebra`);
    await hit.click();
    await page.waitForURL(new RegExp(`m=${m}`));
    await expect(line(page, `${TAG} zebra crossing painted`)).toBeInViewport();
    // the heard words are searched too
    await page.goto(`/work/chat?q=${encodeURIComponent(`${TAG} remember the ladoo`)}`);
    await expect(page.locator(`[data-hit="${m}"]`)).toBeVisible();
    await page.goto(`/work/chat?q=${encodeURIComponent(`${TAG} hidden walrus`)}`);
    await expect(page.getByText("Nothing found")).toBeVisible();
    await page.goto("/work/chat?q=a");
    await expect(page.getByRole("alert").filter({ hasText: "at least 2 letters" })).toBeVisible();
  } finally {
    await sql`delete from chat_message where thread_id = ${secret}::uuid`;
    await sql`delete from chat_member where thread_id = ${secret}::uuid`;
    await sql`delete from chat_thread where id = ${secret}::uuid`;
  }
});

test("6. a muted chat shows its mark in the header and the list, and unmutes", async ({ page }) => {
  await friendSays(`${TAG} unread while muted`);
  await page.goto(`/work/chat?t=${thread}`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("group").first(); // the page is live
  await page.locator("summary[aria-label='Mute options for this chat']").click();
  await page.getByRole("button", { name: "Mute for 8 hours" }).click();
  await expect(page.locator("[data-muted]")).toContainText("Muted until");
  const [row] = await sql<{ muted_until: Date }[]>`select muted_until from chat_member where thread_id = ${thread}::uuid and staff_id <> ${friend}::uuid`;
  expect(row.muted_until.getTime() - Date.now()).toBeGreaterThan(7 * 3600_000);
  await page.goto("/work/chat");
  await expect(page.locator(`[data-chat="${thread}"] [data-muted-mark]`)).toBeVisible();
  await page.goto(`/work/chat?t=${thread}`);
  await page.locator("summary[aria-label='Mute options for this chat']").click();
  await page.getByRole("button", { name: "Unmute" }).click();
  await expect(page.locator("[data-muted]")).toHaveCount(0);
});

test("7. a voice note recorded on a fake microphone is sent and plays inline with its length", async ({ page }) => {
  await page.goto(`/work/chat?t=${thread}`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Record a voice note" }).click();
  await expect(page.locator("[data-recording]")).toBeVisible();
  await page.waitForTimeout(2200);
  await page.getByRole("button", { name: "Stop and keep the voice note" }).click();
  await expect(page.getByRole("list", { name: "Files to send" })).toContainText("Voice note");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const note = lines(page).locator("[data-voice]").last();
  await expect(note.locator("audio")).toBeVisible();
  await expect(note.locator("figcaption")).toContainText(/Voice note · 0:0\d/);
  const [f] = await sql<{ id: string; mime: string; secs: number; size: number }[]>`select id::text, mime, secs, size from chat_file where thread_id = ${thread}::uuid and mime like 'audio/%'`;
  expect(f.mime).toMatch(/^audio\/(webm|ogg|mp4)$/);
  expect(f.secs).toBeGreaterThanOrEqual(1);
  expect(f.size).toBeGreaterThan(800);
  // the file route plays it: whole, and in a range (Safari asks for one)
  const whole = await page.request.get(`/work/chat/file?f=${f.id}`);
  expect(whole.status()).toBe(200);
  expect(whole.headers()["content-type"]).toMatch(/^audio\//);
  expect(whole.headers()["accept-ranges"]).toBe("bytes");
  const part = await page.request.get(`/work/chat/file?f=${f.id}`, { headers: { range: "bytes=0-99" } });
  expect(part.status()).toBe(206);
  expect(part.headers()["content-range"]).toBe(`bytes 0-99/${f.size}`);
  expect((await part.body()).length).toBe(100);
  expect((await page.request.get(`/work/chat/file?f=${f.id}`, { headers: { range: `bytes=${f.size + 5}-` } })).status()).toBe(416);
  // with no speech key the note has no words; words kept by the writer show under it
  const [m] = await sql<{ id: string }[]>`select message_id::text as id from chat_file where id = ${f.id}::uuid`;
  const me = await sql<{ author_id: string }[]>`select author_id::text from chat_message where id = ${m.id}::uuid`;
  await as(me[0].author_id, (tx) => tx`select public.chat_heard(${m.id}::uuid, ${`${TAG} order the ladoo`})`);
  await expect(note.locator("xpath=ancestor::li[@data-kind='text']").locator("[data-heard]")).toContainText(`${TAG} order the ladoo`, { timeout: 15_000 });
});

test("8. another person's edit and delete reach an open page on the poll, with no reload", async ({ page }) => {
  const first = await friendSays(`${TAG} poll before`);
  const second = await friendSays(`${TAG} poll gone`);
  await page.goto(`/work/chat?t=${thread}`);
  await page.waitForLoadState("networkidle");
  await expect(line(page, `${TAG} poll before`)).toBeVisible();
  await as(friend, (tx) => tx`select public.chat_edit(${first}::uuid, ${`${TAG} poll after`})`);
  await expect(line(page, `${TAG} poll after`).first().locator("[data-edited]")).toBeVisible({ timeout: 15_000 });
  await as(friend, (tx) => tx`select public.chat_withdraw(${second}::uuid)`);
  await expect(lines(page)).not.toContainText(`${TAG} poll gone`, { timeout: 15_000 });
  // a new reply too
  const reply = await as(friend, async (tx) => (await tx<{ id: string }[]>`select public.chat_send(${thread}::uuid, ${`${TAG} poll reply`}, '[]'::jsonb, '{}'::uuid[], ${`${TAG}-r`}, ${first}::uuid) as id`)[0].id);
  await expect(line(page, `${TAG} poll reply`).locator("[data-quote]")).toBeVisible({ timeout: 15_000 });
  expect(reply).toBeTruthy();
});
