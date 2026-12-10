/**
 * U161 — the kit's ChatThread and the parent desk's ticket states (SO-class-desk, ADR 0150; docs/frontend/DESIGN.md §0), on the
 * real desk (/children/parents) now that the blocks gallery that held a sample is retired (ADR 0213). One check, never layout:
 * each bubble says its kind with its who + time line, a staff note says it is not shown to the parent and no other bubble does,
 * the waiting chat's state is a chip with its words and tone, and the kit's words and tones for the desk's kinds and states are
 * the ones the desk shows. Rows and chats from tests/desk-rows.ts (the run's own Chatwoot); all made up.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { CHAT_KIND_WORDS } from "../components/chat-thread";
import { STATES } from "../components/status-chip";
import { deskRows, EDUCATOR, freshChats, MINE, signedIn } from "./desk-rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });

test.beforeAll(async () => {
  await deskRows(sql);
});
test.afterAll(async () => {
  await sql.end();
});

test("ChatThread says each kind in words, marks the note not for the parent, and the desk's states are chips @core", async ({ browser }) => {
  await freshChats();
  const context = await signedIn(browser, EDUCATOR.email);
  const page = await context.newPage();
  await page.goto("/children/parents?show=all");
  // the waiting chat's state in the queue: a chip with its words and tone
  const chip = page.getByRole("row").filter({ hasText: "Finn Fox's mother" }).locator('[data-block="StatusChip"][data-status="waitingOnUs"]');
  await expect(chip).toHaveAttribute("data-tone", "wait");
  await expect(chip).toHaveText("waiting on us");
  // the chat, opened
  await page.goto(`/children/parents?show=all&t=${MINE}`);
  const chat = page.getByRole("list", { name: "Chat with Finn Fox's mother" });
  const items = chat.getByRole("listitem");
  await expect(items).toHaveCount(3);
  expect(await items.evaluateAll((els) => els.map((e) => e.getAttribute("data-kind")))).toEqual(["parent", "note", "parent"]);
  await expect(items.nth(0)).toContainText("Finn Fox's mother · ");
  await expect(items.nth(0)).toContainText("Finn will be away on 9 and 10 Dec");
  await expect(items.nth(1)).toContainText(new RegExp(`^${CHAT_KIND_WORDS.note} · .*Dev Dill.* · `));
  await expect(items.nth(1)).toContainText("Not shown to the parent");
  await expect(chat.getByText("Not shown to the parent")).toHaveCount(1);
  // the kit's words for a form bubble and the desk's three states, as the desk draws them
  expect(CHAT_KIND_WORDS.form).toBe("From the parent's page");
  for (const [state, tone, words] of [["waitingOnUs", "wait", "waiting on us"], ["answered", "ok", "answered"], ["noClassYet", "quiet", "no class yet"]] as const) {
    expect(STATES[state].tone, state).toBe(tone);
    expect(STATES[state].words, state).toBe(words);
  }
  await context.close();
});
