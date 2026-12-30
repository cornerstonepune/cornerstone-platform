/**
 * U51 — The educator's site is held to its rules (goals/uxf-ux-foundation.yaml, docs/ux-rules.md). Nimish, 2026-10-22:
 * "a significant shift to the ui/ux - ensuring there are proper rules/flows/tabular views, no long table, all info
 * displayed is consistent, well formatted, every page has a purpose, a sequence and all pages, flows, views are educator
 * backward".
 *
 * Every page is read as it renders and held to the rules that can be measured there: a table past the row limit, a column
 * of zeros or dashes, a count that differs from the menu's, a page with no main action or no next step, a line under the
 * title past 140 characters. A page that still breaks one is named in `workflows.json` under `ux.frozen` with the rules its code breaks
 * (the list only shrinks: tests/test_ux_rules.py, `engine ratchet`); a page off the list must keep them all. The
 * rules that can be read from the code alone are held by packages/engine/tests/test_ux_rules.py, with no database.
 *
 * A class of the test's own, twelve children, makes the longest table the site draws; it and a paper with an answer
 * waiting are kept (evidence is append-only), as the other specs' are.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { menu } from "./menu";
import postgres from "postgres";
import { paperAt } from "./paper-screen";
import { aClass, aReadPaper } from "./rows";
import { aK2Note, k2Class, k2Lesson, voiceSwitch } from "./k2-rows";
import { timetableSwitch } from "./educator-screens";
import { SIGNED_IN } from "../playwright.config";
import { BAR_HEIGHT_PX, FILTER_FROM_ROWS, PURPOSE_MAX, SEARCH_PX, TABLE_ROW_LIMIT, TOP_BAR_MIN_PX, groupRows, isEmptyCell, pageOf, visibleColumns } from "../lib/ux-rules";

const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "U51-CLASS";
const NAMES = ["Asha", "Bina", "Chitra", "Dev", "Esha", "Farid", "Gita", "Hari", "Indu", "Jai", "Kiran", "Lata"];
const FROZEN: Record<string, string[]> = JSON.parse(
  readFileSync(path.resolve(__dirname, "../../../workflows.json"), "utf8"),
).ux.frozen;
const PHONE = { width: 390, height: 844 };
let kids: Record<string, string>;
let answer: string;
let classId: string;
let paper: string; // the paper screen of the paper with an answer waiting

test.beforeAll(async () => {
  kids = await aClass(sql, SECTION, "G2", NAMES);
  const [ws] = await sql<{ id: string; item_ids: string[] }[]>`
    select id, item_ids from sheet_template
    where source = 'library' and retired_at is null and skill_set_code = 'ADD.2D2D' and difficulty = 'Medium' order by code limit 1`;
  const { sheet } = await aReadPaper(sql, {
    qr: "CS51A001",
    child: kids.Asha,
    template: ws.id,
    items: ws.item_ids.slice(0, 2),
    reads: [{ status: "correct", read: "1" }, { status: "needs_teacher", read: "7" }],
  });
  [{ id: answer }] = await sql<{ id: string }[]>`
    select r.id from item_result r join capture c on c.id = r.capture_id join sheet_instance si on si.id = c.sheet_instance_id
    where si.qr_code = 'CS51A001' and r.status = 'needs_teacher' limit 1`;
  [{ id: classId }] = await sql<{ id: string }[]>`select id from school_class where label = ${SECTION} limit 1`;
  paper = (await paperAt({ sheet }));
});
test.afterAll(async () => {
  await sql.end();
});

test("the rules are numbers in one place: ten rows, 140 characters", () => {
  expect([TABLE_ROW_LIMIT, PURPOSE_MAX]).toEqual([10, 140]);
});

test("a cell of nothing, a dash or a zero is empty; a column of them is not shown", () => {
  for (const v of [null, undefined, "", " ", "—", "-", "–", 0, "0", "0.0", false]) expect(isEmptyCell(v), String(v)).toBe(true);
  for (const v of [1, "10", "a", "0 of 4", "—x"]) expect(isEmptyCell(v), String(v)).toBe(false);
  type Row = { name: string; late: number; note: string };
  const col = (key: keyof Row, keep = false) => ({ key, label: key, value: (r: Row) => r[key], keep });
  const rows: Row[] = [{ name: "a", late: 0, note: "—" }, { name: "b", late: 0, note: "" }];
  expect(visibleColumns([col("name"), col("late"), col("note")], rows).map((c) => c.key)).toEqual(["name"]);
  expect(visibleColumns([col("name"), col("late", true)], rows).map((c) => c.key)).toEqual(["name", "late"]);
  expect(visibleColumns([col("name"), col("late")], [{ ...rows[0], late: 2 }]).map((c) => c.key)).toEqual(["name", "late"]);
});

test("rows past the limit are paged or grouped, never shown at once", () => {
  const rows = Array.from({ length: 23 }, (_, i) => ({ week: i < 12 ? "W41" : "W40", i }));
  expect(pageOf(rows, 1).rows).toHaveLength(TABLE_ROW_LIMIT);
  expect(pageOf(rows, 3)).toMatchObject({ page: 3, pages: 3 });
  expect(pageOf(rows, 3).rows).toHaveLength(3);
  expect(pageOf(rows, 99).page).toBe(3); // a page past the end is the last
  expect(pageOf([], 1)).toMatchObject({ page: 1, pages: 1 });
  expect(groupRows(rows, (r) => r.week).map((g) => [g.name, g.rows.length])).toEqual([["W41", 12], ["W40", 11]]);
});

async function open(page: Page, url: string) {
  await page.goto(url);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(page.locator("main")).not.toContainText("Loading…");
}

/** What a rendered page breaks, by rule name (the names of workflows.json `ux.frozen`). */
async function breaks(page: Page): Promise<string[]> {
  return page.evaluate(
    ({ limit, max, filterFrom }) => {
      const out = new Set<string>();
      // a table of six rows or more has the one filter row above it (rule 9); a state is never colour alone (rule 10)
      if ([...document.querySelectorAll("main table")].some((t) => t.querySelectorAll("tbody tr:not(.under)").length >= filterFrom) && !document.querySelector("main [data-filterbar]")) out.add("no-filter");
      if ([...document.querySelectorAll("main [data-status]")].some((c) => !c.querySelector("svg") || !(c.textContent ?? "").trim())) out.add("no-icon");
      const empty = (s: string) => /^\s*([-–—]|0+([.,]0+)?)?\s*$/.test(s);
      for (const t of document.querySelectorAll("main table")) {
        // its own rows: a table opened under a row (copies, papers) is counted as its own table
        const rows = [...t.querySelectorAll(":scope > tbody > tr:not(.under)")];
        // a table folded into groups (one tbody each) keeps each group under the limit, not the whole table
        // (the ten-row limit is retired: ADR 0213 rule 12, no pagination, long lists scroll under a sticky head and filters)
        void limit;
        // a paged table keeps its columns the same on every page: a column with nothing on this page has its words on another
        const paged = !!t.closest("div")?.parentElement?.querySelector("nav[aria-label$=' pages']");
        const width = paged ? 0 : Math.max(0, ...rows.map((r) => r.children.length));
        for (let c = 0; c < width; c++) {
          const cells = rows.map((r) => r.children[c]).filter(Boolean);
          const head = t.querySelectorAll("thead th")[c];
          if (cells.length > 1 && head && head.textContent?.trim() && cells.every((x) => empty(x.textContent ?? ""))) out.add("empty-column");
        }
      }
      const seen = new Map<string, Set<string>>();
      for (const el of document.querySelectorAll("[data-count]")) {
        const k = el.getAttribute("data-count")!;
        seen.set(k, (seen.get(k) ?? new Set()).add((el.textContent ?? "").trim()));
      }
      if ([...seen.values()].some((v) => v.size > 1)) out.add("count");
      // Today (now My day) is where the day starts and sends nowhere further (`next={null}`, its sections each carry their own button): it keeps the action, not a next step
      // A page the menu or its section's tabs light (ADR 0213, the kit's pages: `next={null}`) is reached and left by them, with the
      // trail's back and forward (rule 9): it needs no next step of its own
      const lit = [...document.querySelectorAll("nav a[aria-current=page]")].some((a) => {
        const p = new URL((a as HTMLAnchorElement).href).pathname;
        return location.pathname === p || location.pathname.startsWith(p === "/" ? "/\u0000" : `${p}/`);
      });
      // A page under one of those has its way back above its title, or the menu's own line lit beside it (page check 155): a button at its foot said it twice
      const way = !!document.querySelector("[data-trail] a[href], nav[data-rail] a[aria-current=page]");
      // My day's board of what waits: every row there is its own action, and the day is chosen on the Today tab alone (ADR 0295)
      const board = document.querySelector("[data-my-tasks]");
      if ((!document.querySelector("[data-ux=action]") && !board) || (!document.querySelector("[data-ux=next]") && !lit && !way && !board && !document.querySelector("[data-today-block]"))) out.add("shell");
      const purpose = document.querySelector("main header p");
      if (purpose && (purpose.textContent ?? "").length > max) out.add("line");
      return [...out];
    },
    { limit: TABLE_ROW_LIMIT, max: PURPOSE_MAX, filterFrom: FILTER_FROM_ROWS },
  );
}

const ROUTES = (): [string, string][] => [
  ["/my-day", "/my-day"],
  ["/", "/"],
  ["/library", "/library"],
  ["/worksheets/taxonomy", "/worksheets/taxonomy"],
  ["/worksheets/[qr]", "/worksheets/CS51A001"],
  ["/children/assessments", "/children/assessments"],
  // the assessment screen is the paper screen's address without its Sr. No.
  ["/children/assessments/[key]", paper.replace(/\/[^/]+$/, "")],
  ["/make", "/make"],
  ["/make/[section]", `/make/${SECTION}`],
  ["/make/[section]/week", `/make/${SECTION}/week`],
  ["/children/assessments/[key]/[roll]", paper],
  ["/children/assessments/[key]/[roll]?answer", `${paper}?answer=${answer}#a-${answer}`],
  ["/children", "/children"],
  ["/children/[class]?view=topic", `/children/${classId}?view=topic`],
  ["/children/[class]?view=matrix", `/children/${classId}?view=matrix`],
  ["/growth/[id]", `/growth/${kids.Asha}`],
  ["/children/reports", "/children/reports"],
  ["/setup/how-it-works", "/setup/how-it-works"],
];

test("every page keeps the rules, or is named as still breaking them, and only those", async ({ browser }) => {
  test.setTimeout(300_000);
  const page = await (await browser.newContext({ storageState: SIGNED_IN })).newPage();
  const wrong: string[] = [];
  const measured: string[] = [];
  for (const [route, url] of ROUTES()) {
    await open(page, url);
    const found = await breaks(page);
    // A page still on the list is built by hand and shows whatever the rows give it: measured, not held. A page off it
    // is on the blocks and keeps every rule.
    if (FROZEN[route]) measured.push(`${route}: ${found.join(", ") || "-"}`);
    else if (found.length) wrong.push(`${route}: ${found.join(", ")}`);
  }
  test.info().annotations.push({ type: "still breaking, by hand", description: measured.join("\n") });
  expect(wrong, "a page off workflows.json ux.frozen breaks a rule").toEqual([]);
  await page.context().close();
});

// The K2 voice-note pages (task M1-04) are shown only while voice.screens_enabled is on: switched on for this test alone,
// with the placeholder K2 class of tests/k2-rows.ts, and off again whatever happens. Each keeps every rule. Recording is on the lesson
// (page charter Part C, "Record: merge into B4"), which opens while the timetable is open: switched on here as well.
test("the K2 voice-note pages keep every rule while voice notes are switched on", async ({ browser }) => {
  const k = await k2Class(sql);
  const note = await aK2Note(sql, k, "Activity 904, level 2. Above 3. Below 5. The rest did as expected.");
  const lesson = await k2Lesson(sql, k.klass);
  await voiceSwitch(sql, true);
  await timetableSwitch(sql, true);
  const page = await (await browser.newContext({ storageState: SIGNED_IN })).newPage();
  try {
    const wrong: string[] = [];
    for (const [route, url] of [
      ["/today", "/today?open=wait:group-notes"],
      ["/period/[id]", `/period/${lesson}`],
      ["/notes", `/notes?class=${k.klass}`],
      ["/notes/[id]", `/notes/${note}`],
    ]) {
      await open(page, url);
      const found = await breaks(page);
      expect(FROZEN[route], `${route} is a new page: never on ux.frozen`).toBeUndefined();
      if (found.length) wrong.push(`${route}: ${found.join(", ")}`);
    }
    // with recording off (D-065) the lesson, which then offers only typing, and What needs doing keep the rules too
    await voiceSwitch(sql, true, false);
    for (const [route, url] of [
      ["/today", "/today?open=wait:group-record"],
      ["/period/[id]", `/period/${lesson}`],
    ]) {
      await open(page, url);
      const found = await breaks(page);
      if (found.length) wrong.push(`${route} (recording off): ${found.join(", ")}`);
    }
    expect(wrong).toEqual([]);
  } finally {
    await voiceSwitch(sql, false);
    await timetableSwitch(sql, false);
    await page.context().close();
  }
});

test("on a phone the main action of a paper with an answer to check is a thumb's size", async ({ browser }) => {
  const page = await (await browser.newContext({ storageState: SIGNED_IN, viewport: PHONE })).newPage();
  await open(page, `${paper}?answer=${answer}#a-${answer}`);
  for (const b of await page.locator("[data-ux=action] button, [data-ux=action] a, [data-ux=next]").all()) {
    expect((await b.boundingBox())!.height, await b.textContent() ?? "").toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.context().close();
});


const DESKTOP = { width: 1440, height: 900 };

test("the top bar: the menu button is full-size, the student search is a compact field", async ({ browser }) => {
  const page = await (await browser.newContext({ storageState: SIGNED_IN, viewport: DESKTOP })).newPage();
  for (const url of ["/today", "/children/assessments", "/children", "/"]) {
    await open(page, url);
    expect((await page.locator("[data-bar]").first().locator("div").first().boundingBox())!.height, `${url}: the bar`).toBe(BAR_HEIGHT_PX);
    for (const door of await (await menu(page)).getByRole("link").all())
      expect((await door.boundingBox())!.height, `${url}: a line of the menu`).toBeGreaterThanOrEqual(TOP_BAR_MIN_PX);
    await expect(page.locator("[data-viewing]"), `${url}: no Viewing control in the bar`).toHaveCount(0);
    const search = page.getByRole("search", { name: "Find a child or paper" }).getByRole("combobox");
    const box = (await search.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(TOP_BAR_MIN_PX);
    expect(Math.round(box.width), `${url}: the search is a field, about ${SEARCH_PX} px`).toBeLessThanOrEqual(SEARCH_PX + 20);
    expect(Math.round(box.width)).toBeGreaterThanOrEqual(SEARCH_PX - 20);
    // pressing it moves nothing beside it (page check, 29 Dec 2026): what it finds opens in a list under it
    await search.focus();
    await expect(search).toHaveAttribute("aria-expanded", "true");
  }
  await page.context().close();
});

test("Assessments is a table of aligned columns with the one filter row, and a row's state is its typed next action", async ({ browser }) => {
  const page = await (await browser.newContext({ storageState: SIGNED_IN, viewport: DESKTOP })).newPage();
  await open(page, "/children/assessments?view=table");
  expect(FROZEN["/children/assessments"]).toBeUndefined();
  expect(await breaks(page)).toEqual([]);
  const table = page.locator(".data-table table").first();
  const heads = (await table.locator("thead th").allInnerTexts()).map((h) => h.trim());
  // Checked and Signed off are left off while every row shown is 0 (lib/ux-rules.ts visibleColumns: an empty column is not drawn)
  // a paper reads as its topic, and how far it has come (back, checked, signed off) is one Progress cell (Nimish, 17 Dec 2026)
  for (const h of ["Topic", "Day", "Progress", "Next"]) expect(heads, "columns").toContain(h);
  // text left, numbers right, a state in the middle: heading and cells together
  const align = async (name: string) => {
    const i = heads.indexOf(name);
    return table.locator(`tbody tr[data-assessment] td:nth-child(${i + 1})`).first().evaluate((el) => getComputedStyle(el).textAlign);
  };
  expect(await align("Topic")).toBe("left");
  // where a paper stands is its one next step (Nimish, 10 Dec 2026: no "Waits for" column saying it twice): a typed action, an icon and words
  const next = table.locator("[data-assessment-next][data-action]");
  expect(await next.count()).toBeGreaterThan(0);
  for (const c of await next.all()) {
    await expect(c.locator("svg").first()).toBeVisible();
    expect((await c.textContent())!.trim().length).toBeGreaterThan(2);
  }
  // the filter row is in the same place, and a filter shows itself and clears in one click
  const filters = page.locator("[data-filterbar]");
  await expect(filters).toBeVisible();
  // one row (page charter A4): the grade, stage and topic are tags; the seldom-used subject and week wait behind More filters (ADR 0295)
  await filters.locator("details[data-more-filters] > summary").click();
  const week = await filters.locator('select[name="week"] option').nth(1).getAttribute("value");
  await filters.locator('select[name="week"]').selectOption(week!);
  await expect(page).toHaveURL(/week=/);
  await expect(page.locator("[data-active-filters]")).toContainText("Week:");
  await page.locator("[data-active-filters]").getByRole("link", { name: "Clear" }).click();
  await expect(page).not.toHaveURL(/week=/);
  await expect(page.locator("[data-active-filters]")).toHaveCount(0);
  await page.context().close();
});
