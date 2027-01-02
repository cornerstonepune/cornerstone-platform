/**
 * U339 — My day is one list of what needs the person (ADR 0339). The rules of the list, then the list beside the page it counts from:
 *   1 late first, then today, this week, later, no date; in each, urgent first
 *   2 a few families are named, a line each with its own next step; more are one line that opens the same families on Families
 *   3 class work is a line a kind for a leader and a line a kind and class for an educator; recording a note is no line
 *   4 the addresses My day's tabs had open the tag that holds what they named
 *   5 signed in: nothing stands twice, and a line of families counts what Families' own tag counts
 */
import { expect, test } from "@playwright/test";
import { familyNeeds, inOrder, tagOf, whenOn, workNeeds, type Need } from "../app/(app)/my-day/needs";
import type { Wait } from "../app/(app)/setup/families/waits";
import type { Task } from "../lib/todo";

const TODAY = "2027-01-04";
const need = (key: string, on: string | null, urgent = false): Need => ({ key, tag: "jobs", title: key, href: null, classes: [], when: whenOn(on, TODAY), urgent, step: null });

test("1. late first, then today, this week, later and no date; in each, urgent first, then the oldest", () => {
  const got = inOrder([need("none", null), need("later", "2027-02-01"), need("late-new", "2027-01-03"), need("today", TODAY), need("late-old", "2027-01-01"), need("week", "2027-01-06"), need("late-urgent", "2027-01-03", true)]);
  expect(got.map((n) => n.key)).toEqual(["late-urgent", "late-old", "late-new", "today", "week", "later", "none"]);
  expect(got.map((n) => n.when.words)).toEqual(["1 day late", "3 days late", "1 day late", "Today", "Wed 6-Jan", "Mon 1-Feb", "No date"]);
  expect(whenOn("2027-01-05", TODAY, "09:30:00").words).toBe("Tomorrow, 9:30");
});

test("2. up to three families are named with their own next step; more are one line that opens Families on the same tag", () => {
  const late: Wait = { kind: "late", words: "School fees late", since: "2027-01-01", next: { say: "Remind", act: "send", href: "/fees/x/whatsapp?parent=0", chat: true } };
  const families = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `f${i}`, name: `Made-up ${i}`, waits: [late] }));
  const few = familyNeeds(families(3), TODAY, "January");
  expect(few.map((n) => [n.title, n.about?.[0].words, n.when.words, n.href])).toEqual([0, 1, 2].map((i) => ["School fees late", `Made-up ${i} family`, "3 days late", `/setup/families/f${i}`]));
  expect(few[0].step).toMatchObject({ say: "Remind", chat: true });
  const many = familyNeeds(families(4), TODAY, "January");
  expect(many).toHaveLength(1);
  expect(many[0]).toMatchObject({ title: "Fees late", href: "/setup/families?show=late", about: [{ words: "4 families" }], when: { rank: 0, words: "Late" } });
  // an invoice sent before its day waits with the parent, not with the school
  expect(familyNeeds([{ id: "f", name: "Made-up", waits: [{ ...late, kind: "invoice" }] }], TODAY, "January")).toEqual([]);
});

test("3. class work is a line a kind for a leader, a line a kind and class for an educator; recording a note is no line", () => {
  const task = (id: string, kind: Task["kind"], section: string): Task => ({ id, kind, what: "", where: section, many: "1", state: "waiting", action: "Mark as taught", href: "/x", sections: [section], shows: "", subject: "NUM" }) as unknown as Task;
  const tasks = [task("a", "taught", "G1 Gurukul"), task("b", "taught", "G2 Gurukul"), task("c", "record", "G2 Gurukul")];
  const at = (key: string) => `/my-day?open=wait:${key}`;
  expect(workNeeds(tasks, true, at).map((n) => [n.key, n.classes, n.step])).toEqual([["taught~", ["G1 Gurukul", "G2 Gurukul"], { say: "See all 2", kind: "check", href: "/my-day?open=wait:taught~" }]]);
  expect(workNeeds(tasks, false, at).map((n) => [n.key, n.classes])).toEqual([["taught~G1_Gurukul", ["G1 Gurukul"]], ["taught~G2_Gurukul", ["G2 Gurukul"]]]);
});

test("4. the addresses the tabs had open the tag that holds what they named", () => {
  expect([{ show: "onme" }, { show: "onme", type: "parents" }, { show: "onme", type: "papers" }, { show: "onme", type: "tasks" }, { show: "work", lane: "done" }, { tag: "late" }, { tag: "nonsense" }].map((q) => tagOf(q))).toEqual(["all", "families", "classes", "jobs", "done", "late", "all"]);
});

test("5. nothing stands twice, late stands first, and a line of families counts what Families counts", async ({ page }) => {
  await page.goto("/my-day");
  const lines = page.locator("[data-my-tasks] tr[data-need]");
  await expect(lines.first()).toBeVisible();
  const [keys, ranks] = await Promise.all([lines.evaluateAll((els) => els.map((e) => e.getAttribute("data-need")!)), lines.evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-rank"))))]);
  expect(new Set(keys).size).toBe(keys.length);
  expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  const many = await lines.filter({ hasText: /\d+ families/ }).evaluateAll((els) => els.map((e) => ({ href: e.querySelector("[data-family-need]")!.getAttribute("href")!, n: Number(e.querySelector("td[data-label=About]")!.textContent!.replace(/\D/g, "")) })));
  for (const { href, n } of many) {
    await page.goto(href);
    await expect(page.locator('[data-filterbar] [aria-current="true"], [data-filterbar] [aria-current="page"], [data-filterbar] [aria-selected="true"]').first(), href).toContainText(String(n));
  }
});
