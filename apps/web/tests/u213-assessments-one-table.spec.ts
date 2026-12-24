/**
 * U213 (ADR 0213, batch B2; replaces U87's board) — Assessments as one table, grade > topic > paper (Nimish, 10 Dec 2026). It was:
 * U87 — Assessments as the page charter's B6 draws it (docs/frontend/page-charter.md §B6, and Part C's rows "An assessment / a child's
 * paper → become B6's panel" and "Upload papers → delete, inside B6"): a Board of four lanes of compact cards, Make an assessment as the one
 * primary action, the one filter row, and on the right the assessment's panel (Copies · Upload · Check · Results) or, with nothing chosen,
 * three numbers. One test per charter line. Uploading a file itself is proved on the panel's Upload tab by u44-upload-on-marking.
 *
 * A class of the spec's own (U87-BOARD, Grade 2), its children named from tests/fake-names.ts: a class assessment with one copy with the
 * children, one read with an answer to judge (its scan read two days ago, so its check is overdue) and one signed off; another week's
 * copy with the children; a home assessment waiting for approval; and a practice paper signed off.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { FAKE_FIRST_NAMES } from "./fake-names";
import { gradesOn } from "./grades";
import { aClass, aReadPaper } from "./rows";
import { isoWeek } from "../lib/week";

test.use({ viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "U87-BOARD";
const THIS = isoWeek();
const LIST = `/children/assessments?class=${SECTION}`;
const [ALBA, BEA, CAL, DOT] = FAKE_FIRST_NAMES;
const QR = { alba: "CS87A001", bea: "CS87A002", cal: "CS87A003", dot: "CS87A004", home: "CS87A005", practice: "CS87A006" };
let kids: Record<string, string> = {};

test.beforeAll(async () => {
  kids = await aClass(sql, SECTION, "G2", [ALBA, BEA, CAL, DOT]);
  const [{ tenant }] = await sql<{ tenant: string }[]>`select tenant_id as tenant from child_now where id = ${kids[ALBA]}`;
  const ws = await sql<{ id: string; item_ids: string[] }[]>`
    select id, item_ids from sheet_template
    where source = 'library' and retired_at is null and band = 'G2' and array_length(item_ids, 1) >= 2
      and skill_set_code = (select skill_set_code from sheet_template where source = 'library' and retired_at is null and band = 'G2'
                            and array_length(item_ids, 1) >= 2 order by skill_set_code limit 1)
    order by code limit 2`;
  if (ws.length < 2) throw new Error(`needs two library worksheets of one Grade 2 skill set; the database has ${ws.length}`);
  const paper = (qr: string, child: string, week: string, kind: string, status: string) => sql`
    insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, week, section, kind, print_status, approved_by, approved_at)
    select ${tenant}, ${qr}, ${ws[0].id}, ${child}, to_date(${week}, 'IYYY-"W"IW'), ${SECTION}, ${kind}, ${status},
           ${status === "new" ? null : "u87"}, ${status === "new" ? null : sql`now()`}
    where not exists (select 1 from sheet_instance where qr_code = ${qr})`;
  await paper(QR.alba, kids[ALBA], THIS, "assessment", "printed");
  await paper(QR.bea, kids[BEA], THIS, "assessment", "printed");
  await paper(QR.cal, kids[CAL], THIS, "assessment", "printed");
  await paper(QR.dot, kids[DOT], "2026-W02", "assessment", "printed");
  await paper(QR.home, kids[DOT], THIS, "focus", "new");
  await paper(QR.practice, kids[CAL], THIS, "practice", "printed");
  await sql`update sheet_instance set print_status = 'new', approved_by = null, approved_at = null where qr_code = ${QR.home}`;
  const items = ws[0].item_ids.slice(0, 2);
  // Bea's copy read, one answer waiting for a person, its scan two days old: a check overdue
  const bea = await aReadPaper(sql, { qr: QR.bea, child: kids[BEA], template: ws[0].id, items, reads: [{ status: "correct", key: true }, { status: "needs_teacher", read: "7", why: "under the confidence floor" }] });
  await sql`update capture set created_at = now() - interval '2 days' where id = ${bea.capture}`;
  // Cal's class copy and practice paper read and signed off (once: evidence is append-only)
  for (const qr of [QR.cal, QR.practice]) {
    const [done] = await sql`select 1 from sheet_instance si join capture c on c.sheet_instance_id = si.id and c.superseded_by is null
                             join item_result r on r.capture_id = c.id and r.state = 'confirmed' where si.qr_code = ${qr} limit 1`;
    if (done) continue;
    const p = await aReadPaper(sql, { qr, child: kids[CAL], template: ws[0].id, items, reads: [{ status: "correct", key: true }, { status: "correct", key: true }] });
    await sql`select confirm_results(${kids[CAL]}::uuid, 'e2e@cornerstone.test', ${p.capture}::uuid)`;
  }
});
test.afterAll(async () => {
  // nothing left waiting on Today for the specs after this one
  await sql`update sheet_instance set print_status = 'printed', approved_by = coalesce(approved_by, 'u87'), approved_at = coalesce(approved_at, now())
            where section = ${SECTION} and print_status = 'new'`;
  await sql.end();
});

const panel = (page: Page) => page.locator("[data-block=DetailPanel]");
const table = (page: Page) => page.getByRole("table", { name: "Every assessment" });
/** The class's row for the next step it waits on: one each (see the fixture above). */
const rowFor = (page: Page, next: RegExp) => table(page).locator("tr[data-assessment]").filter({ has: page.locator("[data-assessment-next]", { hasText: next }) });

test("the one primary action: Make an assessment, typed `make`, asks the paper's type first (ADR 0249)", async ({ page }) => {
  await page.goto(LIST);
  const make = page.locator('main [data-ux=action] summary[data-action="make"]');
  await expect(make).toHaveText("Make an assessment");
  await expect(page.locator("main [data-ux=action] [data-action=upload]")).toHaveText("Upload papers");
  // no generic parent-notes button: the notes are signed on each assessment's own row (Publish)
  await expect(page.locator("main [data-ux=action] [data-action=sign]")).toHaveCount(0);
  await make.click();
  const types = page.getByRole("region", { name: "Make an assessment" }).locator("[data-make-type]");
  // a name of the educator's own prints in place of the type (ADR 0249)
  await expect(page.getByRole("region", { name: "Make an assessment" }).locator('input[name="title"]')).toBeVisible();
  await expect(types).toHaveText([/^Class assessment/, /^Home assessment/, /^Evaluation/, /^Class practice/]);
  await types.filter({ hasText: /^Evaluation/ }).getByRole("radio").check();
  await page.getByRole("region", { name: "Make an assessment" }).getByRole("button", { name: "Choose the class" }).click();
  await expect(page).toHaveURL(/make=class/);
  await expect(page).toHaveURL(/kind=evaluation/);
});

test("one flat table: a grade switch with no every-grade, stage and topic tags with counts, and no group rows inside the table", async ({ page }) => {
  // Nimish, 10 Dec 2026, on live: "this isnt even a table", "never ending tables ... multiple tables stacked one below another"
  await page.goto("/children/assessments");
  await expect(page.getByRole("table")).toHaveCount(1);
  await expect(table(page).locator("tr[data-fold], tr.under")).toHaveCount(0);
  expect(await table(page).locator("tbody").count()).toBe(1);
  const grades = await gradesOn(page);
  expect(grades.every, "no every-grade").toBe(false);
  expect(grades.on, "one grade at a time").toBeTruthy();
  // four stages and every paper (Nimish, 17 Dec 2026: "there are just four stages"); the page opens on All, most urgent first
  const stages = page.getByRole("group", { name: "Stage" });
  await expect(stages.locator("[data-seg]")).toHaveText([/^All\s*\d+$/, /^Make\s*\d+$/, /^Upload\s*\d+$/, /^Check\s*\d+$/, /^Publish\s*\d+$/]);
  await expect(stages.locator("[aria-current=true]")).toHaveText(/^All\s*\d+$/);
  // never longer than the page's limit
  expect(await table(page).locator("tr[data-assessment]").count()).toBeLessThanOrEqual(10);
  // Grade 2, every paper: the tag's count is the rows shown (or the rows shown and the rest said under the table)
  await page.goto("/children/assessments?grade=G2&status=all");
  expect((await gradesOn(page)).on).toBe("G2");
  const n = Number((await stages.locator("[aria-current=true] b").innerText()).replace(/,/g, ""));
  const shown = await table(page).locator("tr[data-assessment]").count();
  // nothing hidden (ten papers or fewer) is no line at all: asking it for its number would wait out the whole test
  const more = page.locator("[data-hidden-rows]");
  const rest = (await more.count()) ? Number(await more.getAttribute("data-hidden-rows")) : 0;
  expect(shown + rest).toBe(n);
});

test("a row: the topic, skills, levels, type, day, one progress cell, and the next step as a typed action", async ({ page }) => {
  await page.goto(LIST);
  await expect(table(page).locator("tr[data-assessment]").first()).toBeVisible(); // the page streams: its head is read once its rows are there
  const heads = (await table(page).locator("thead th").allInnerTexts()).map((h) => h.trim());
  // the next step is the row's state: no "Waits for" column saying it twice
  // one class: no Class column (the grade switch says where the papers come from)
  expect(heads).toEqual(["", "Topic", "Skills", "Levels", "Type", "Day", "Progress", "Next"]);
  const row = rowFor(page, /^Check 1 answer$/);
  await expect(row).toHaveCount(1);
  await expect(row.locator('td[data-label="Type"]')).toHaveText("Class assessment");
  await expect(row.locator('td[data-label="Progress"]')).toHaveText("2 of 3 back · 1 checked · 1 signed off");
  const next = row.locator("[data-assessment-next]");
  await expect(next).toHaveAttribute("data-action", "check");
  // checking happens on a child's paper itself: the action lands on the first paper waiting for a person
  await next.click();
  await expect(page).toHaveURL(/\/children\/assessments\/[^/]+\/2$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Check the answers");
});

test("the paper's name opens its own page; the approve, print and upload steps are typed sign, print and upload", async ({ page }) => {
  await page.goto(LIST);
  await expect(rowFor(page, /^Approve$/).locator("[data-assessment-next]")).toHaveAttribute("data-action", "sign");
  await expect(rowFor(page, /^Upload$/).locator("[data-assessment-next]")).toHaveAttribute("data-action", "upload");
  const name = rowFor(page, /^Check 1 answer$/).locator("a[data-assessment-row]");
  const href = (await name.getAttribute("href"))!;
  expect(href).toMatch(/^\/children\/assessments\/assessment~U87-BOARD~/);
  await name.click();
  await expect(page).toHaveURL(href);
  await expect(page.getByRole("heading", { name: "Each child’s copy" })).toBeVisible();
});

test("select-many: ticking papers shows the bar, and Print copies sends every ticked paper's codes to the print address", async ({ page }) => {
  await page.goto(LIST);
  const bar = page.getByRole("region", { name: "Chosen papers" });
  await expect(bar).toBeHidden();
  await rowFor(page, /^Check 1 answer$/).getByRole("checkbox").check();
  await expect(bar).toBeVisible();
  await expect(bar).toContainText("1 paper chosen");
  const print = bar.locator('[data-action="print"]');
  await expect(print).toHaveText("Print copies");
  await expect(print).toHaveAttribute("formaction", "/api/papers/print");
  const codes = (await rowFor(page, /^Check 1 answer$/).getByRole("checkbox").getAttribute("value"))!.split(",");
  expect(codes.sort()).toEqual([QR.alba, QR.bea, QR.cal].sort());
  await bar.getByRole("button", { name: "Clear" }).click();
  await expect(bar).toBeHidden();
});

test("the right side opens from Upload: Copies · Upload · Check · Results; a link that is not Google Drive is refused in words", async ({ page }) => {
  await page.goto(LIST);
  await rowFor(page, /^Upload$/).locator("[data-assessment-next]").click();
  const p = panel(page);
  await expect(p).toHaveAttribute("data-panel", "open");
  await expect(p.getByRole("tab")).toHaveText(["Copies", "Upload", "Check", "Results"]);
  await expect(p.getByRole("tab", { name: "Upload" })).toHaveAttribute("aria-selected", "true");
  // the list stays where it was, beside it
  await expect(table(page)).toBeVisible();
  await p.getByLabel("Link to the scan on Google Drive").fill("https://example.com/a-scan.pdf");
  await p.getByRole("button", { name: "Read it" }).click();
  await expect(page).toHaveURL(/read=not-a-link/);
  await expect(page).toHaveURL(/tab=upload/);
  await expect(panel(page)).toContainText("Paste the link to the scan on Google Drive");
  // and no child's name: the copies are said by Sr. No.
  await panel(page).getByRole("tab", { name: "Copies" }).click();
  for (const n of [ALBA, BEA, CAL, DOT]) await expect(panel(page)).not.toContainText(n);
  await panel(page).locator("[data-panel-close]").click();
  await expect(panel(page)).toHaveCount(0);
});

test("the counts are filter tags, not boxes: each stage tag's number is its rows, and overdue checks are a line to Across classes", async ({ page }) => {
  await page.goto(LIST);
  await expect(panel(page)).toHaveCount(0);
  const stages = page.getByRole("group", { name: "Stage" });
  const n = async (k: string) => Number(await stages.locator(`[data-seg="${k}"] b`).innerText());
  // the class's own rows (see the fixture): this week's class paper to check, the home paper to approve, another week's with the children
  expect(await n("check")).toBe(1);
  expect(await n("make")).toBe(1); // the home paper to approve
  expect(await n("upload")).toBe(1);
  expect(await n("publish")).toBe(1); // the practice paper, signed off: its results are in
  await stages.locator('[data-seg="check"]').click();
  await expect(page).toHaveURL(/status=check/);
  await expect(table(page).locator("tr[data-assessment]")).toHaveCount(1);
  // overdue checks: every paper with an answer waiting longer than the school's setting, as Across classes counts them
  const [{ n: overdue }] = await sql<{ n: number }[]>`
    select count(distinct k.id)::int as n from item_result r join capture k on k.id = r.capture_id and k.superseded_by is null
    join sheet_instance si on si.id = k.sheet_instance_id left join child_now ch on ch.id = si.child_id
    where r.status in ('unreadable', 'needs_teacher') and coalesce(si.section, ch.section) is not null
      and k.created_at < now() - make_interval(hours => (select value::numeric from config where key = 'across.check_overdue_hours')::int)`;
  expect(overdue).toBeGreaterThan(0); // Bea's, read two days ago
  // the number is kept a minute per person (lib/queries-across.ts `overdueKept`): a page of this person's opened in the minute before
  // this spec's rows were made shows the old number until the minute is up (22 Dec 2026, a spec just before this one in its shard)
  test.setTimeout(150_000);
  await expect(async () => {
    await page.reload();
    await expect(page.locator("[data-overdue]")).toHaveAttribute("data-overdue", String(overdue), { timeout: 3_000 });
  }).toPass({ timeout: 90_000, intervals: [5_000] });
  await expect(page.locator("[data-overdue] a")).toHaveAttribute("href", "/across");
});

test("school words carry a tip: the Progress column says what back, checked and signed off mean in place", async ({ page }) => {
  await page.goto(LIST);
  await expect(page.getByRole("button", { name: /^What "progress" means$/i })).toBeVisible();
});

test("Part C: the Upload papers page is gone: its address answers 308 to the list", async ({ page, request }) => {
  const res = await request.get("/capture", { maxRedirects: 0 });
  expect(res.status()).toBe(308);
  expect(res.headers().location).toBe("/children/assessments");
  await page.goto("/capture");
  await expect(page).toHaveURL(/\/children\/assessments$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Assessments");
});
