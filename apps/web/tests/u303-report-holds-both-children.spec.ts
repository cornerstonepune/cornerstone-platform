/**
 * U303: two children of one assessment who share a Sr. No. are both in its reports (found on live, 25 Dec 2026).
 *
 * A child sat a class's paper and has since moved to another class, where their Sr. No. is one a child of the first class has too. The class
 * report kept one paper a Sr. No., so one of the two was missing from it, and their report and parent note opened as the other child's.
 * The papers are the test's own (tests/rows.ts).
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { ENGINE_PORT } from "../playwright.config";
import { aClass, aReadPaper, aWorksheet } from "./rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const by = "e2e@cornerstone.test";
let key = "";
let kids: { stayed: string; moved: string; other: string };

/** A draft note of the test's own, from the engine's facts, whose first line says whose it is. */
async function keepNote(child: string, line: string) {
  const r = await fetch(`http://127.0.0.1:${ENGINE_PORT}/child/${child}/assessment/${encodeURIComponent(key)}/note`, { headers: { "X-Engine-Key": process.env.E2E_ENGINE_KEY! } });
  const { facts } = await r.json();
  const draft = { where_now: [line], effort_next: ["The next step is checking each answer once it is written."], at_home: ["At the shop, ask [child] how much two things cost together."] };
  await sql`
    insert into parent_note (tenant_id, child_id, week, body, prompt_version, assessment_key, created_at)
    select tenant_id, id, current_date, ${JSON.stringify({ facts, draft })}, 1, ${key}, clock_timestamp() from child_now where id = ${child}::uuid`;
}

test.beforeAll(async () => {
  const here = await aClass(sql, "U303-HERE", "G3", ["Kavin", "Omkar"]);
  const there = await aClass(sql, "U303-THERE", "G4", ["Rishaan"]);
  kids = { stayed: here.Kavin, moved: there.Rishaan, other: here.Omkar };
  const w = await aWorksheet(sql, {
    code: "U303-A", title: "U303 paper", date: "2026-10-29", band: "G3", week: "U303-WEEK",
    items: ["4 + 3", "5 + 2"].map((expr, i) => ({ n: i + 1, page: 1, expr, question: expr })),
  });
  const right = { status: "correct", read: "7", checkedBy: by };
  const wrong = { status: "wrong", read: "9", checkedBy: by };
  for (const [qr, child, reads] of [
    ["CS30300A", kids.stayed, [right, right]],
    ["CS30300B", kids.moved, [wrong, wrong]],
    ["CS30300C", kids.other, [right, wrong]],
  ] as const) {
    const p = await aReadPaper(sql, { qr, child, template: w.template, items: w.items, reads: [...reads] });
    // the class the paper was given to stays on the paper when its child moves
    await sql`update sheet_instance set section = 'U303-HERE' where id = ${p.sheet}`;
    await sql`select confirm_results(${child}::uuid, ${by}, ${p.capture}::uuid)`;
    [{ key }] = await sql<{ key: string }[]>`select assessment_key as key from paper_assessment where sheet_instance_id = ${p.sheet}`;
  }
  // a signed note is never deleted (ADR 0196): an earlier run's stays as history, under the drafts written now
  await sql`delete from parent_note where assessment_key = ${key} and approved_by is null`;
  await keepNote(kids.stayed, "This note is for the child who stayed.");
  await keepNote(kids.moved, "This note is for the child who moved.");
});
test.afterAll(async () => {
  await sql`delete from parent_note where assessment_key = ${key} and approved_by is null`;
  await sql.end();
});

const base = () => `/children/assessments/${encodeURIComponent(key)}/report`;
const childsReport = async (page: Page, child: string, score: string) => {
  await expect(page.getByRole("heading", { level: 1 })).toContainText(`Sr. No. 1 · ${child}`);
  await expect(page.locator("[data-child-sheet]")).toContainText(score);
};

for (const width of [1440, 390])
  test(`the class report has a row for each of the two, and each opens its own report, at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base());
    const rows = page.locator("[data-child-row]");
    await expect(rows).toHaveCount(3);
    await expect(rows.filter({ hasText: "Kavin" })).toContainText("2 of 2");
    await expect(rows.filter({ hasText: "Rishaan" })).toContainText("0 of 2");
    await expect(page.locator("[data-report-grid] [data-row]")).toHaveCount(3);
    // a group of children says which of the two it means; a Sr. No. of one child stays bare
    await expect(page.locator("[data-teach]").first()).toContainText("Sr. No. 1 (Rishaan)");
    await expect(page.locator("[data-teach]").first()).not.toContainText("Kavin");
    await expect(rows.filter({ hasText: "Omkar" }).getByRole("link")).toHaveAttribute("href", /\/report\/2$/);

    await rows.filter({ hasText: "Rishaan" }).getByRole("link").click();
    await childsReport(page, "Rishaan", "0 of 2");
    await page.goto(base());
    await rows.filter({ hasText: "Kavin" }).getByRole("link").click();
    await childsReport(page, "Kavin", "2 of 2");
  });

test("print every child prints both", async ({ page }) => {
  await page.goto(`${base()}/print`);
  await expect(page.locator("[data-child-report]")).toHaveCount(3);
  await expect(page.locator('[data-child-report="1"]').filter({ hasText: "Rishaan" })).toHaveCount(1);
  await expect(page.locator('[data-child-report="1"]').filter({ hasText: "Kavin" })).toHaveCount(1);
});

test("the notes list opens each child's own note, and signing one comes back to that child", async ({ page }) => {
  for (const [child, name, line, score] of [[kids.stayed, "Kavin", "the child who stayed", "2 of 2"], [kids.moved, "Rishaan", "the child who moved", "0 of 2"]]) {
    await page.goto(`/children/assessments/parent-notes?assessment=${encodeURIComponent(key)}`);
    await page.locator(`[data-note="${child}|${key}"] [data-open-note]`).click();
    await childsReport(page, name, score);
    await expect(page.locator("[data-note]").first()).toContainText(line);
  }
  await page.locator("[data-note-read]").check();
  await page.getByRole("button", { name: "Sign this note" }).click();
  await expect(page.locator("[data-note-approved]")).toContainText("Signed by");
  await childsReport(page, "Rishaan", "0 of 2");
  const signed = await sql<{ child: string }[]>`select distinct child_id::text as child from parent_note where assessment_key = ${key} and approved_by is not null`;
  expect(signed.map((s) => s.child)).toEqual([kids.moved]);
});
