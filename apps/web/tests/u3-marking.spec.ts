/**
 * U3 — Marking (goals/u3-marking.yaml), on the Assessments board since the Upload papers page was retired (page charter B6).
 *
 * Capture & Mark and Check answers are one area: papers in, and every answer on them settled by the engine, checked
 * by a person or still waiting — by class, by child and by worksheet — with the queue inside it and how the reader
 * is doing. The counts are checked against the tables themselves, from the definition written out here, not against
 * the view the page reads.
 *
 * The class is the test's own: two Grade 2 children, three read papers of two worksheets. One paper is signed off,
 * which makes evidence, and evidence is append-only, so the class is made once and kept.
 */
import { aChildIn } from "./rows";
import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import postgres from "postgres";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "U3-TEST";

type Answer = [status: string, read: string, by?: "typed" | "judged"];
// Two papers, entered by the engine exactly as a real paper is (`engine legacy paper`): four sums and a question
// only a person can judge. Dev sat both, Esha the first; on Dev's first paper nothing waits and it is signed off.
const SUMS = ["46 + 38", "57 + 28", "68 + 27", "59 + 24"];
const WORKSHEETS = [
  { code: "U3-A", title: "U3 paper A", date: "2026-09-01" },
  { code: "U3-B", title: "U3 paper B", date: "2026-09-08" },
];
const PAPERS: { child: string; sheet: string; code: string; answers: Answer[]; signed?: boolean }[] = [
  {
    child: "Dev",
    sheet: "U3TEST-1",
    code: "U3-A",
    answers: [["correct", "84"], ["correct", "85"], ["correct", "95"], ["wrong", "73"], ["correct", "the tens", "judged"]],
    signed: true,
  },
  {
    child: "Dev",
    sheet: "U3TEST-2",
    code: "U3-B",
    answers: [["correct", "84"], ["correct", "85"], ["unreadable", ""], ["needs_teacher", "8 3"], ["correct", "95", "typed"]],
  },
  {
    child: "Esha",
    sheet: "U3TEST-3",
    code: "U3-A",
    answers: [["correct", "84"], ["correct", "85"], ["wrong", "85", "typed"], ["unreadable", ""], ["needs_teacher", "the ones"]],
  },
];

/** The engine enters a paper from its definition, as `engine legacy paper` always does; returns its question ids. */
function enterPaper(w: (typeof WORKSHEETS)[number]): void {
  const dir = mkdtempSync(path.join(tmpdir(), "u3-"));
  const file = path.join(dir, `${w.code}.json`);
  writeFileSync(
    file,
    JSON.stringify({
      ...w,
      band: "G2",
      week: SECTION,
      pages: [{ n: 1, mask: 0 }],
      items: [
        ...SUMS.map((expr, i) => ({ n: i + 1, page: 1, expr, question: expr })),
        { n: 5, page: 1, kind: "text", rung: "X1", question: "Which place did you regroup?" },
      ],
    }),
  );
  execFileSync(path.resolve(__dirname, "../../../bin/engine"), ["legacy", "paper", file], {
    env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL },
  });
  rmSync(dir, { recursive: true });
}

async function testClass(): Promise<Record<string, string>> {
  const kids: Record<string, string> = {};
  const [{ tenant_id }] = await sql<{ tenant_id: string }[]>`select id as tenant_id from tenant limit 1`;
  for (const [roll, name] of [["1", "Dev"], ["2", "Esha"]]) {
    const [had] = await sql<{ id: string }[]>`select id from child_now where section = ${SECTION} and roll_no = ${roll}`;
    if (had) {
      kids[name] = had.id;
      continue;
    }
    const [{ id }] = [{ id: await aChildIn(sql, SECTION, "G2", roll) }];
    await sql`insert into pii.child (tenant_id, child_id, first_name) values (${tenant_id}, ${id}, ${name})`;
    kids[name] = id;
  }
  const [made] = await sql`select 1 from sheet_instance where qr_code = 'U3TEST-1'`;
  if (made) return kids;
  for (const w of WORKSHEETS) enterPaper(w);
  for (const p of PAPERS) {
    const [t] = await sql<{ id: string; item_ids: string[] }[]>`
      select id, item_ids from sheet_template where source = 'legacy' and batch_id = ${p.code}`;
    const [{ id: sheet }] = await sql<{ id: string }[]>`
      insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, print_status)
      values (${tenant_id}, ${p.sheet}, ${t.id}, ${kids[p.child]}, 'returned') returning id`;
    const [{ id: cap }] = await sql<{ id: string }[]>`
      insert into capture (tenant_id, path, pages, status, sheet_instance_id)
      values (${tenant_id}, ${p.sheet + ".pdf"}, 1, 'processed', ${sheet}) returning id`;
    for (const [i, [status, read, by]] of p.answers.entries()) {
      const raw = JSON.stringify({ child_answer: read, answer_state: read ? "written" : "blank", why: read ? "" : "no number" });
      const [{ id }] = await sql<{ id: string }[]>`
        insert into item_result (tenant_id, capture_id, item_id, rid, raw_read, status)
        values (${tenant_id}, ${cap}, ${t.item_ids[i]}, 'a', ${raw}, ${status}) returning id`;
      if (by) {
        await sql`
          insert into read_correction (tenant_id, child_id, capture_id, item_result_id, model_read, human_read, by, judged)
          values (${tenant_id}, ${kids[p.child]}, ${cap}, ${id}, ${read}, ${read}, 'e2e', ${by === "judged" ? status : null})`;
      }
    }
    if (p.signed) await sql`select confirm_results(${kids[p.child]}::uuid, 'e2e', ${cap}::uuid)`;
  }
  return kids;
}

// Where an answer stands, written out from the engine's rule: waiting while its status needs a person; checked by a
// person once a person typed, confirmed or judged it; otherwise settled by the engine.
const STANDING = sql`
  case when r.status in ('unreadable', 'needs_teacher') then 'waiting'
       when exists (select 1 from read_correction rc where rc.item_result_id = r.id) then 'person'
       else 'engine' end`;
type Counts = { papers: number; engine: number; person: number; waiting: number };
async function counts(where = sql`true`): Promise<Counts> {
  const [c] = await sql<Counts[]>`
    select count(distinct si.id)::int as papers,
           count(*) filter (where ${STANDING} = 'engine')::int as engine,
           count(*) filter (where ${STANDING} = 'person')::int as person,
           count(*) filter (where ${STANDING} = 'waiting')::int as waiting
    from item_result r join capture c on c.id = r.capture_id join sheet_instance si on si.id = c.sheet_instance_id
    join child_now ch on ch.id = si.child_id join sheet_template t on t.id = si.sheet_template_id
    -- a voided copy is no paper of the class's: Upload papers and the Assessments list both leave it out
    where c.superseded_by is null and si.print_status <> 'void' and ${where}`;
  return c;
}

let kids: Record<string, string> = {};
test.beforeAll(async () => {
  kids = await testClass();
});
test.afterAll(async () => sql.end());

// The Upload papers page that held Marking's by-class, by-child and by-worksheet tables is retired (page charter B6): an assessment's
// answers waiting for a person are its row's next action ("Check 4 answers") and its panel's Check tab (Nimish, 10 Dec 2026: no stat boxes).
test("the class's answers waiting for a person are where the engine says they stand: each row's Check action", { tag: "@core" }, async ({ page }) => {
  const mine = await counts(sql`ch.section = ${SECTION}`);
  expect(mine).toEqual({ papers: 3, engine: 8, person: 3, waiting: 4 });
  await page.goto(`/children/assessments?class=${SECTION}`);
  const checks = page.locator('tr[data-assessment] [data-assessment-next][data-stage="check"]');
  await expect(checks.first()).toBeVisible();
  const judged = (await checks.allInnerTexts()).reduce((x, t) => x + Number(/Check (\d+) answers?/.exec(t)?.[1] ?? 0), 0);
  expect(judged).toBe(mine.waiting);
  // each child's waiting answers are on the Check tab of the assessment they sat
  // the card's action opens the first paper with answers waiting, straight away (18 Nov)
  await page.locator('[data-assessment-next][data-action="check"]').first().click();
  await page.waitForURL(/\/children\/assessments\/[^/?#]+\/[^/?#]+/);
  await expect(page.locator("[data-summary]")).toContainText(/ [1-9]\d* waits? for the educator/);
  expect(Object.keys(kids)).toHaveLength(2);
});

test("the queue of answers to check is the board at the stage Read, to check, its count one click away", async ({ page }) => {
  const [{ n }] = await sql<{ n: number }[]>`
    select count(*)::int as n from item_result r join capture c on c.id = r.capture_id join sheet_instance si on si.id = c.sheet_instance_id
    where c.superseded_by is null and si.print_status <> 'void' and r.status in ('unreadable', 'needs_teacher')
      -- an answer left out of the marks waits for no one (ADR 0168): the board does not count it
      and not exists (select 1 from answer_left_out x where x.item_result_id = r.id)`;
  expect(n).toBeGreaterThanOrEqual(3);
  // each row's Check action says how many of its answers wait to be judged, and together they are the count. One grade at a time
  // (Nimish, 10 Dec 2026), ten rows at most unless every row is asked for
  await page.goto("/children/assessments?status=check");
  // the grades are tags up to four, one dropdown past that (ADR 0295). The page streams: they are read once they are there
  const tags = page.getByRole("group", { name: "Grade" });
  const list = page.locator("[data-filterbar] select[name=grade]");
  await expect(tags.or(list)).toBeVisible();
  const grades = (await list.count())
    ? await list.locator("option").evaluateAll((es) => es.map((e) => (e as HTMLOptionElement).value))
    : await tags.locator("[data-seg]").evaluateAll((es) => es.map((e) => e.getAttribute("data-seg")!));
  const sumOf = async () =>
    (await page.locator('tr[data-assessment] [data-assessment-next][data-stage="check"]').allInnerTexts()).reduce((x, t) => x + Number(/Check (\d+) answers?/.exec(t)?.[1] ?? 0), 0);
  let judged = 0;
  for (const g of grades) {
    // a grade of more than ten is shown whole by its "show all" link
    await page.goto(`/children/assessments?status=check&grade=${g}&rows=all`);
    await expect(page.getByRole("group", { name: "Stage" })).toBeVisible();
    await expect(page.locator("[data-hidden-rows]")).toHaveCount(0);
    judged += await sumOf();
  }
  expect(judged, "the answers the list it opens says wait").toBe(n);
});

test("every assessments view fits a phone, with the class's own papers on it", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 860 });
  const board = `/children/assessments?class=${SECTION}`;
  for (const url of [board, `${board}&view=table`, `${board}&view=reading`]) {
    await page.goto(url, { waitUntil: "networkidle" });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${url} must not scroll sideways`).toBeLessThanOrEqual(1);
  }
  // the card's check action opens the first paper waiting, which must not scroll sideways either
  await page.goto(board, { waitUntil: "networkidle" });
  await page.locator('[data-assessment-next][data-action="check"]').first().click();
  await page.waitForURL(/\/children\/assessments\/[^/?#]+\/[^/?#]+/);
  await page.waitForLoadState("networkidle");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, "the paper must not scroll sideways").toBeLessThanOrEqual(1);
});
