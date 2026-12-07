/**
 * U161 — the kit's ChatThread and the parent desk's ticket states (SO-class-desk, ADR 0150; docs/frontend/DESIGN.md §0), on
 * the blocks gallery as every part of the kit is (/setup/blocks, the coordinator). One check, never layout: each bubble says
 * its kind in words with its who + time line, a staff note says it is not shown to the parent and no other bubble does, and
 * the desk's three states are chips with their words and tones from StatusChip's STATES table.
 */
import { expect, test } from "@playwright/test";

test("ChatThread says each kind in words, marks the note not for the parent, and the desk's states are chips @core", async ({ page }) => {
  await page.goto("/setup/blocks?open=ChatThread");
  const sample = page.locator('[data-sample="ChatThread"]');
  const chat = sample.getByRole("list", { name: "Chat with Finn Fox's mother" });
  const items = chat.getByRole("listitem");
  await expect(items).toHaveCount(4);
  expect(await items.evaluateAll((els) => els.map((e) => e.getAttribute("data-kind")))).toEqual(["form", "note", "parent", "school"]);
  await expect(items.nth(0)).toContainText("From the parent's page · Finn Fox's mother · 6 Dec 14:10");
  await expect(items.nth(1)).toContainText("Note for staff · Office (Esha Elder) · 6 Dec 15:02");
  await expect(items.nth(1)).toContainText("Not shown to the parent");
  await expect(items.nth(2)).toContainText("Finn Fox's mother · 6 Dec 15:20");
  await expect(items.nth(3)).toContainText("Asha Almond (K2 F educator) · 6 Dec 16:01");
  await expect(items.nth(3)).toContainText("We will go over it on Friday.");
  await expect(chat.getByText("Not shown to the parent")).toHaveCount(1);
  for (const [state, tone, words] of [["waitingOnUs", "wait", "waiting on us"], ["answered", "ok", "answered"], ["noClassYet", "quiet", "no class yet"]]) {
    const chip = sample.locator(`[data-block="StatusChip"][data-status="${state}"]`);
    await expect(chip).toHaveAttribute("data-tone", tone);
    await expect(chip).toHaveText(words);
  }
});
