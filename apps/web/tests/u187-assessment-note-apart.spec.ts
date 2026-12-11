/**
 * U187 — an assessment's note stays on its assessment (ADR 0182 item 4: `parent_note.assessment_key`; the whole-child parent
 * report and its lists never read it as the child's report), and these report pages have no red (Nimish, 8 Dec: green and
 * amber only): a wrong answer is marked amber, told apart by word and icon.
 *
 * A class of the spec's own (U187-NOTE, Grade 2), one class assessment of a library worksheet, two children signed off,
 * each with a note of the test's own written from the engine's facts.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { ENGINE_PORT } from "../playwright.config";
import { FAKE_FIRST_NAMES } from "./fake-names";
import { aClass, aReadPaper, type Read } from "./rows";
import { isoWeek } from "../lib/week";

test.use({ viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "U187-NOTE";
const BOARD = `/children/assessments?class=${SECTION}`;
const [ANU, BEN] = FAKE_FIRST_NAMES;
const QR = { 1: "CS187A01", 2: "CS187A02" } as const;
let kids: Record<string, string> = {};
let key = "";

type Facts = { parts: { id: string }[]; mistakes: { id: string; example?: { question: string; wrote: string; answer: string } }[] };

async function engine(path: string): Promise<{ facts: Facts; note: unknown }> {
  const r = await fetch(`http://127.0.0.1:${ENGINE_PORT}${path}`, { headers: { "X-Engine-Key": process.env.E2E_ENGINE_KEY! } });
  return r.json();
}

/** A note of the test's own, from the facts alone, naming the child only as [child]. */
async function keepNote(child: string) {
  const { facts } = await engine(`/child/${child}/assessment/${encodeURIComponent(key)}/note`);
  const draft = {
    where_now: ["[child] is comfortable with the first part of this paper.", "The other parts are still growing."],
    effort_next: ["The next step is taking more care with each answer, and checking it once it is written."],
    at_home: ["At the shop, ask [child] to tell you how much two things cost together and how they worked it out."],
  };
  await sql`
    insert into parent_note (tenant_id, child_id, week, body, prompt_version, assessment_key)
    select tenant_id, id, to_date(${isoWeek()}, 'IYYY-"W"IW'), ${JSON.stringify({ facts, draft })}, 1, ${key}
    from child_now where id = ${child}::uuid`;
}

test.beforeAll(async () => {
  kids = await aClass(sql, SECTION, "G2", [ANU, BEN]);
  const [{ tenant }] = await sql<{ tenant: string }[]>`select tenant_id as tenant from child_now where id = ${kids[ANU]}`;
  const [ws] = await sql<{ id: string; items: string[] }[]>`
    select t.id, t.item_ids[1:4]::text[] as items from sheet_template t
    where t.source = 'library' and t.retired_at is null and t.band = 'G2' and cardinality(t.item_ids) >= 4
    order by t.code limit 1`;
  if (!ws) throw new Error("needs a library worksheet of Grade 2 with four questions");
  const by = "e2e@cornerstone.test";
  const R: Read = { status: "correct", key: true };
  const W: Read = { status: "wrong", read: "1", checkedBy: by };
  const copies: [keyof typeof QR, string, Read[]][] = [
    [1, kids[ANU], [R, R, R, W]],
    [2, kids[BEN], [R, W, W, R]],
  ];
  for (const [roll, child, reads] of copies) {
    const qr = QR[roll];
    await sql`
      insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, week, section, kind, print_status, approved_by, approved_at)
      select ${tenant}, ${qr}, ${ws.id}, ${child}, to_date(${isoWeek()}, 'IYYY-"W"IW'), ${SECTION}, 'assessment', 'printed', 'u187', now()
      where not exists (select 1 from sheet_instance where qr_code = ${qr})`;
    const [done] = await sql`select 1 from sheet_instance si join capture c on c.sheet_instance_id = si.id and c.superseded_by is null
                             join item_result r on r.capture_id = c.id and r.state = 'confirmed' where si.qr_code = ${qr} limit 1`;
    if (done) continue;
    const p = await aReadPaper(sql, { qr, child, template: ws.id, items: ws.items.slice(0, reads.length), reads });
    await sql`select confirm_results(${child}::uuid, ${by}, ${p.capture}::uuid)`;
  }
  [{ key }] = await sql<{ key: string }[]>`select assessment_key as key from paper_assessment where sheet_instance_id =
                                           (select id from sheet_instance where qr_code = ${QR[1]})`;
  await sql`delete from parent_note where assessment_key = ${key}`;
  await keepNote(kids[ANU]);
  await keepNote(kids[BEN]);
});
test.afterAll(async () => {
  await sql`delete from parent_note where assessment_key = ${key}`;
  await sql.end();
});

async function report(page: Page, roll?: number) {
  await page.goto(BOARD);
  // the paper's name in the one table opens its own page (ADR 0213 batch B2)
  const href = (await page.locator("a[data-assessment-row]").first().getAttribute("href"))!;
  await page.goto(`${href}/report${roll ? `/${roll}` : ""}`);
}


test("1. an assessment's note is never the child's whole report: the parent report page and the reports list ignore it", async ({ page }) => {
  await page.goto(`/growth/${kids[ANU]}/parent`);
  await expect(page.locator("main")).not.toContainText("At the shop");
  await page.goto("/children/reports");
  await expect(page.locator("main")).not.toContainText("At the shop");
});

test("2. no red on the report pages: a wrong answer is marked amber, apart from a blank by word and icon", async ({ page }) => {
  await report(page, 2);
  const wrong = page.locator('[data-answer] [data-mark="wrong"]').first();
  await expect(wrong).toBeVisible();
  // the report draws its marks in its own sheet (report.css): a wrong answer's words are the wait (amber) colour, never red
  const [colour, amber] = await wrong.evaluate((el) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--state-wait)";
    el.parentElement!.appendChild(probe);
    const want = getComputedStyle(probe).color;
    probe.remove();
    return [getComputedStyle(el).color, want];
  });
  expect(colour).toBe(amber);
});
