import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, type Browser, type Page } from "@playwright/test";
import type postgres from "postgres";
import { paperAt } from "./paper-screen";
import { aReadPaper, type Read } from "./rows";
import { TEST_STAFF } from "./global-setup";

// What the specs of the one-page Check (u135, u136; ADR 0137, S22 C1 to C7; ADR 0160, S22 R8) share: the kinds of reading a paper is made of, a scan drawn for
// each copy (no child's scan is in the repository), the page's rows, and what the database holds of an answer.
type Sql = ReturnType<typeof postgres>;
export const ME = TEST_STAFF.email;
export const HELD = { wrong: "read as a wrong answer; a person checks every wrong answer before it counts", blank: "read as blank; a person checks every blank before it counts" };
export const SUMS = ["46 + 38", "57 + 28", "68 + 27", "59 + 24", "35 + 47", "26 + 18"];
export const SUM_ITEMS = SUMS.map((expr, i) => ({ n: i + 1, page: 1, expr, question: expr }));
/** Each question's own printed box, down the page, as fractions of it. */
export const at = (n: number, of = 6) => (of <= 9 ? [0.55, 0.1 * n, 0.9, 0.1 * n + 0.06] : [0.55, 0.05 * n, 0.9, 0.05 * n + 0.035]);
export const box = (n: number) => ({ box: at(n), boxes: 1 });
/** An answer the reader settled alone (one of a paper's is its spot-check), and one a person has since looked at. */
export const right: Read = { status: "correct", key: true };
export const seen = (n: number): Read => ({ ...right, ...box(n), checkedBy: "rows.ts" });
/** The reader read it and the engine marked it wrong, or blank: held for a person's look. The reader stands behind it. */
export const wrong = (read: string, n: number): Read => ({ status: "needs_teacher", read, why: HELD.wrong, guess: read, ...box(n) });
export const blank = (n: number): Read => ({ status: "needs_teacher", why: HELD.blank, ...box(n) });
/** The reader would not stand behind a reading: under its floor, with what it thinks it saw as a guess. */
export const unsure = (guess: string, n: number): Read => ({ status: "unreadable", why: "under the confidence floor", guess, ...box(n) });
export const lost: Read = { status: "needs_teacher", why: "the question was not found on the photograph" };

export type Made = { sheet: string; capture: string; results: string[] };
const SCANS = mkdtempSync(path.join(tmpdir(), "check-page-"));
/** A copy as it was scanned: a page with each question printed and what the child wrote in its box (`wrote`, in question order). */
export async function scan(browser: Browser, name: string, questions: string[], wrote: string[]): Promise<string> {
  const [W, H] = [1240, 1754];
  const shot = await browser.newPage({ viewport: { width: W, height: H } });
  const rows = questions
    .map((q, i) => {
      const [l, t, r, b] = at(i + 1, questions.length);
      const edge = `border:thin solid black;display:flex;align-items:center;justify-content:center;font:italic ${questions.length <= 9 ? 64 : 44}px cursive`;
      return `<div style="position:absolute;left:${W * 0.08}px;top:${H * t}px;font:44px sans-serif;line-height:${H * (b - t)}px">${i + 1}. ${q}${q.includes("?") ? "" : " ="}</div>
        <div style="position:absolute;box-sizing:border-box;left:${W * l}px;top:${H * t}px;width:${W * (r - l)}px;height:${H * (b - t)}px;${edge}">${wrote[i] ?? ""}</div>`;
    })
    .join("");
  await shot.setContent(`<body style="margin:0;background:white">${rows}</body>`, { waitUntil: "load" });
  // not before the page has laid out its fonts and painted (as u50 draws its own page)
  await shot.evaluate(() => document.fonts.ready.then(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))));
  const file = path.join(SCANS, `${name}.png`);
  writeFileSync(file, await shot.screenshot());
  await shot.close();
  return file;
}
/** One child's copy, read: its scan drawn from what the child wrote, its answers as the reader left them. `states`: what the reader said it saw
 *  where that is not "written" or "blank" (illegible ink, a question not found, a tick or sentence for a person), by the answer's place. */
export async function aCopy(
  sql: Sql, browser: Browser,
  p: { qr: string; child: string; on: { template: string; items: string[] }; questions: string[]; wrote: string[]; reads: Read[]; states?: Record<number, string>; more?: Record<number, object> },
): Promise<Made> {
  const made = await aReadPaper(sql, { qr: p.qr, child: p.child, template: p.on.template, items: p.on.items, reads: p.reads, file: await scan(browser, p.qr, p.questions, p.wrote) });
  const states: Record<number, string> = { ...Object.fromEntries(p.reads.flatMap((r, i) => (r.status === "unreadable" ? [[i, "illegible"]] : r === lost ? [[i, "not_found"]] : []))), ...p.states };
  for (const [i, s] of Object.entries(states)) await sql`update item_result set raw_read = (raw_read::jsonb || ${sql.json({ answer_state: s })})::text where id = ${made.results[Number(i)]}`;
  for (const [i, extra] of Object.entries(p.more ?? {})) await sql`update item_result set raw_read = (raw_read::jsonb || ${sql.json(extra as never)})::text where id = ${made.results[Number(i)]}`;
  return made;
}

/** `CHECK_SHOTS=<folder>` also saves a screenshot of a state, for looking at. */
export const shoot = async (page: Page, label: string, whole = true) => {
  if (process.env.CHECK_SHOTS) await page.screenshot({ path: path.join(process.env.CHECK_SHOTS, `${label}.png`), fullPage: whole });
};
export const row = (page: Page, id: string) => page.locator(`tr[data-q="${id}"]`);
/** What the system read of an answer, shown and never typed in (ADR 0160): its number, "blank", or "could not read". */
export const systemRead = (page: Page, id: string) => row(page, id).locator("[data-system-read]");
/** The row's Fix reading box: empty unless a person's reading differs from the system's. Enter or leaving it saves; Esc puts it back; B in it, empty, says blank. */
export const fix = (page: Page, id: string) => row(page, id).locator("input[data-fix]");
/** The words under a row's Result (ADR 0160, S22 R8a/R8b), in full: a fix, a reading of a box the system could not read, a guess left alone,
 *  and a box that holds the sign-off until it has a reading. */
export const FIXED = (system: string) => `You fixed it: the system read ${system}.`;
export const READ_IT = "You read it: the system could not.";
export const UNSURE = "The system was unsure: glance at the picture, fix it only if it is wrong.";
export const NEEDS = "The system could not read this box. Type what the child wrote, or B for blank.";
/** The row's mark in words, as a screen reader is told it; and one of its buttons (Right, Wrong, Blank, Wrong with working: a tick or a sentence only), which is filled (`aria-pressed`) when it is the row's mark. */
export const chip = (page: Page, id: string) => row(page, id).locator("[data-chip]");
export const mark = (page: Page, id: string, m: "right" | "wrong" | "blank" | "working") => page.locator(`tr[data-q="${id}"] + tr.under button[data-mark-btn=${m}]`);
export const note = (page: Page, id: string) => row(page, id).locator("[data-note]");
export const signOff = (page: Page) => page.getByRole("button", { name: /^Sign off/ });
export const bar = (page: Page) => page.locator("[data-part=sign-off]");
export const outline = (page: Page) => page.getByTestId("crop-outline");
export const addressOf = async (p: Made) => new RegExp(`${(await paperAt({ sheet: p.sheet })).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
export async function open(page: Page, p: Made) {
  await page.goto(await paperAt({ sheet: p.sheet }));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Check the answers");
  await expect(page.locator("[data-ready]")).toBeAttached(); // the page's scripts have taken it over
}

export type Press = { url: string; headers: Record<string, string>; body: string };
/** A press as the page sends it to the server, held back before it leaves (`has`: something its body names), to be sent by hand: changed, or twice. */
export async function heldPress(page: Page, has: string, press: () => Promise<unknown>): Promise<Press> {
  let held: Press | undefined;
  await page.route("**/*", async (route) => {
    const r = route.request();
    if (r.method() !== "POST" || !r.postData()?.includes(has)) return route.continue();
    const headers = Object.fromEntries(Object.entries(await r.allHeaders()).filter(([k]) => !k.startsWith(":") && !["content-length", "host", "cookie", "connection"].includes(k)));
    held = { url: r.url(), headers, body: r.postData()! };
    await route.abort();
  });
  await press();
  await expect.poll(() => held).toBeTruthy();
  await page.unroute("**/*");
  return held!;
}
export const sendPress = (page: Page, p: Press, body = p.body) => page.request.post(p.url, { headers: p.headers, data: body });

/** What the database holds, read by a spec for itself. */
export const stored = (sql: Sql) => ({
  /** The paper's one spot-check, as the page and the list of answers to check choose it: the settled answer with the smallest md5 of its id. */
  spotOf: async (p: Made) => (await sql<{ id: string }[]>`select id from item_result where capture_id = ${p.capture} and status = 'correct' order by md5(id::text) limit 1`)[0].id,
  answer: async (id: string) => (await sql<{ status: string; state: string; confirmed_by: string | null }[]>`select status, state, confirmed_by from item_result where id = ${id}`)[0],
  /** What people have said of one answer, oldest first: what was written (`judged` null) and a judgement of it. */
  said: async (id: string) => [...(await sql<{ human_read: string; by: string; judged: string | null }[]>`select human_read, by, judged from read_correction where item_result_id = ${id} order by created_at`)],
  evidence: async (ids: string[]) =>
    (await sql<{ id: string; n: number; by: string[] }[]>`
      select r.id, count(e.id)::int as n, coalesce(array_agg(distinct e.confirmed_by) filter (where e.id is not null), '{}') as by
      from item_result r left join evidence_event e on e.item_result_id = r.id where r.id = any(${ids}) group by r.id`)
      .map((e) => ({ ...e }))
      .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)),
});
