/**
 * U134 — a child away is not waited for. Nimish, 4 Dec 2026: an assessment with absent children stays "With the children" /
 * Upload after the rest are signed off. A copy an educator held away ("Away: hold it for later", the newest `flow_run`
 * 'absent' word on its paper code) is still a copy of the assessment, but once another copy is back the assessment moves on
 * as the papers back say; with none back it is still with the children. Said the same on the assessment's own page, on the
 * board, and where the stage is chosen in the database (the status filter).
 *
 * A Grade 2 class of the test's own (made once and kept: evidence is append-only), three printed copies new each run.
 */
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClass, aReadPaper } from "./rows";
import { assessmentHref } from "../lib/assessment-ui";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "U134-CLASS";
const RUN = randomBytes(2).toString("hex").toUpperCase();
const QR = { First: `CS${RUN}C1`, Second: `CS${RUN}C2`, Third: `CS${RUN}C3` };
let kids: Record<string, string> = {};
let ws: { id: string; item_ids: string[]; set: string };
let week = "";
let tenant = "";

const key = () => ["practice", SECTION, week, ws.set].join("~");
// the one thing to do next, said under the steps
const next = (page: Page) => page.locator('[data-block="Stepper"] + p.b-caption');
// the assessment's row in the one table (ADR 0213 batch B2: the board's lanes are each row's stage and next step)
const onBoard = (page: Page, lane: "children" | "results") =>
  page.locator(`tr[data-assessment="${key()}"]`).filter(lane === "children" ? { has: page.locator('[data-assessment-next][data-action="upload"]') } : { hasText: /Results in|See results/ }); // a row's state is its typed next action (Assessments table)
const board = (status?: string) => `/children/assessments?class=${SECTION}${status ? `&status=${status}` : ""}`;
// the educator's word on the third child's paper: away, or back
const say = (away: boolean) => sql`
  insert into flow_run (tenant_id, flow, trigger, status, finished_at, request)
  values (${tenant}, 'absent', 'u134', 'ok', now(), ${sql.json({ qr: QR.Third, away, by: "e2e" })})`;

test.beforeAll(async () => {
  kids = await aClass(sql, SECTION, "G2", ["First", "Second", "Third"]);
  [{ tenant, week }] = await sql<{ tenant: string; week: string }[]>`
    select tenant_id as tenant, to_char(now(), 'IYYY-"W"IW') as week from child_now where id = ${kids.First}`;
  [ws] = await sql<{ id: string; item_ids: string[]; set: string }[]>`
    select t.id, t.item_ids, t.skill_set_code as set from sheet_template t
    where t.source = 'library' and t.retired_at is null and t.band = 'G2' and cardinality(t.item_ids) >= 2 order by t.code limit 1`;
  await sql`update sheet_instance set print_status = 'void' where section = ${SECTION} and qr_code not like ${`CS${RUN}%`}`;
  for (const [who, qr] of Object.entries(QR)) {
    await sql`
      insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, section, week, kind, print_status, approved_by, approved_at, printed_at)
      values (${tenant}, ${qr}, ${ws.id}, ${kids[who]}, ${SECTION}, to_date(${week}, 'IYYY-"W"IW'), 'practice', 'printed', 'e2e', now(), now())`;
  }
});
test.afterAll(async () => {
  await sql`update sheet_instance set print_status = 'void' where section = ${SECTION} and print_status <> 'void'`;
  await sql.end();
});

test("no paper back and a child away: the assessment is still with the children", async ({ page }) => {
  await say(true);
  await page.goto(assessmentHref(key()));
  await expect(next(page)).toHaveText("With the children. Upload.");
  await expect(page.getByTestId("in")).toHaveText(/0 of 3 in · missing: roll 1, roll 2 · away, held for later: roll 3/);
  await page.goto(board());
  await expect(onBoard(page, "children")).toHaveCount(1);
  await page.goto(board("upload"));
  await expect(onBoard(page, "children")).toHaveCount(1);
});

test("the papers back are signed off and a child is away: the results are in, on its page, on the board and by the stage filter", async ({ page }) => {
  const reads = [{ status: "correct" as const, read: "1" }, { status: "correct" as const, read: "2" }];
  const first = await aReadPaper(sql, { qr: QR.First, child: kids.First, template: ws.id, items: ws.item_ids.slice(0, 2), reads });
  const second = await aReadPaper(sql, { qr: QR.Second, child: kids.Second, template: ws.id, items: ws.item_ids.slice(0, 2), reads });
  // two papers back and read, the third held away: they are signed off next, the absent child is not waited for
  await page.goto(assessmentHref(key()));
  await expect(next(page)).toHaveText("To sign off. Sign off 2 papers.");
  await sql`select confirm_results(${kids.First}::uuid, 'e2e', ${first.capture}::uuid)`;
  await sql`select confirm_results(${kids.Second}::uuid, 'e2e', ${second.capture}::uuid)`;
  await page.reload();
  await expect(next(page)).toHaveText("Results in · 1 away. See results.");
  // the copy held away is still a copy of it
  await expect(page.locator('[data-block="Stepper"]')).toContainText("Results in 2 of 3");
  await expect(page.getByTestId("in")).toHaveText(/2 of 3 in · away, held for later: roll 3/);
  // the board opens on what needs you (status=needs): a paper whose results are in is under Results in, and under Every paper
  await page.goto(board("all"));
  // the board's row counts the copies in (2 of 3: the away child is not counted as missing) and opens the results (B2 row)
  await expect(page.locator(`tr[data-assessment="${key()}"]`)).toContainText("2 of 3");
  await expect(page.locator(`tr[data-assessment="${key()}"]`)).toContainText("See results");
  await expect(onBoard(page, "children")).toHaveCount(0);
  // the stage chosen in the database is the same one
  await page.goto(board("results"));
  await expect(onBoard(page, "results")).toHaveCount(1);
  await page.goto(board("upload"));
  await expect(onBoard(page, "children")).toHaveCount(0);
});

test("said to be back, the child's paper is waited for again", async ({ page }) => {
  await say(false);
  await page.goto(assessmentHref(key()));
  await expect(next(page)).toHaveText("With the children. Upload.");
  await expect(page.getByTestId("in")).toHaveText(/2 of 3 in · missing: roll 3/);
  await page.goto(board("upload"));
  await expect(onBoard(page, "children")).toHaveCount(1);
  await page.goto(board("results"));
  await expect(onBoard(page, "results")).toHaveCount(0);
});
