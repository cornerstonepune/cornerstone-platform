/**
 * U186 — the assessment note (ADR 0182 items 4-6): on a child's assessment report, a note for the parent in three bulleted
 * parts (where the child is, where the effort goes next, one thing at home), the child's name put in for [child], marked a
 * draft until signed; an educator edits a part (held to the facts by the engine) or asks for a part to be rewritten; each
 * note is signed on its own page by an educator who ticks that they read it (ADR 0196), never the class's together. The copy's engine has no model key and the
 * note's prompt is not active, so the test keeps a note of its own written only from the engine's facts, and a rewrite
 * asked here is refused with why, the words unchanged.
 *
 * A class of the spec's own (U186-NOTE, Grade 2), one class assessment of a library worksheet, two children signed off.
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
const SECTION = "U186-NOTE";
const BOARD = `/children/assessments?class=${SECTION}`;
const [ANU, BEN] = FAKE_FIRST_NAMES;
const QR = { 1: "CS186A01", 2: "CS186A02" } as const;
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
    insert into parent_note (tenant_id, child_id, week, body, prompt_version, assessment_key, created_at)
    select tenant_id, id, to_date(${isoWeek()}, 'IYYY-"W"IW'), ${JSON.stringify({ facts, draft })}, 1, ${key}, clock_timestamp()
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
      select ${tenant}, ${qr}, ${ws.id}, ${child}, to_date(${isoWeek()}, 'IYYY-"W"IW'), ${SECTION}, 'assessment', 'printed', 'u186', now()
      where not exists (select 1 from sheet_instance where qr_code = ${qr})`;
    const [done] = await sql`select 1 from sheet_instance si join capture c on c.sheet_instance_id = si.id and c.superseded_by is null
                             join item_result r on r.capture_id = c.id and r.state = 'confirmed' where si.qr_code = ${qr} limit 1`;
    if (done) continue;
    const p = await aReadPaper(sql, { qr, child, template: ws.id, items: ws.items.slice(0, reads.length), reads });
    await sql`select confirm_results(${child}::uuid, ${by}, ${p.capture}::uuid)`;
  }
  [{ key }] = await sql<{ key: string }[]>`select assessment_key as key from paper_assessment where sheet_instance_id =
                                           (select id from sheet_instance where qr_code = ${QR[1]})`;
  // a signed note is never deleted (ADR 0196): an earlier run's signed note stays as history, under the drafts written now
  await sql`delete from parent_note where assessment_key = ${key} and approved_by is null`;
  await keepNote(kids[ANU]);
  await keepNote(kids[BEN]);
});
test.afterAll(async () => {
  await sql`delete from parent_note where assessment_key = ${key} and approved_by is null`;
  await sql.end();
});

async function report(page: Page, roll?: number) {
  await page.goto(BOARD);
  // the paper's name in the one table opens its own page (ADR 0213 batch B2)
  const href = (await page.locator("a[data-assessment-row]").first().getAttribute("href"))!;
  await page.goto(`${href}/report${roll ? `/${roll}` : ""}`);
}

test("1. the child's report leads with the parent's note: three bulleted parts, the name put in, a draft until approved", async ({ page }) => {
  await report(page, 1);
  const note = page.locator("[data-note]");
  await expect(note.locator("[data-note-draft]")).toBeVisible();
  await expect(note.locator('[data-note-part="where_now"] li')).toHaveCount(2);
  await expect(note.locator('[data-note-part="where_now"]')).toContainText(`${ANU} is comfortable`);
  await expect(note).not.toContainText("[child]");
  await expect(note.locator('[data-note-part="effort_next"] li')).toHaveCount(1);
  await expect(note.locator('[data-note-part="at_home"]')).toContainText("At the shop");
  // the note comes before the diagnosis and the evidence
  const first = await page.locator("[data-note], [data-verdict], [data-answer]").first().getAttribute("data-note");
  expect(first).not.toBeNull();
});

test("2. an educator edits a part in place, held to the facts", async ({ page }) => {
  await report(page, 1);
  await page.locator('[data-note-edit="at_home"]').click();
  await page.locator('[data-note-form] textarea[name="at_home"]').fill(`Cook together and let ${ANU} count out the spoons you need.`);
  await page.locator("[data-note-form] [data-note-save]").click();
  await expect(page.locator('[data-note-part="at_home"]')).toContainText("count out the spoons");
  // words the school does not use are refused, with why, and the note is unchanged
  await page.locator('[data-note-edit="at_home"]').click();
  await page.locator('[data-note-form] textarea[name="at_home"]').fill(`${ANU} is weak at this.`);
  await page.locator("[data-note-form] [data-note-save]").click();
  await expect(page.locator("[data-note-refused]")).toContainText("weak");
  await expect(page.locator('[data-note-part="at_home"]')).toContainText("count out the spoons");
});

test("3. an educator asks for a part to be rewritten; with no writer here it is refused with why and nothing changes", async ({ page }) => {
  await report(page, 1);
  const before = await page.locator('[data-note-part="where_now"]').innerText();
  const box = page.locator('[data-rewrite="where_now"]');
  await box.locator("input, textarea").first().fill("make this simpler");
  await box.locator("button").click();
  await expect(page.locator("[data-rewrite-refused]")).toBeVisible();
  await expect(page.locator('[data-note-part="where_now"]')).toHaveText(before);
});

test("4. the class report has no approve-all: each note is signed on its child's page, after ticking it was read", async ({ page }) => {
  await report(page);
  await expect(page.locator("[data-notes]")).toContainText("0 signed · 2 to read and sign");
  await expect(page.locator("[data-notes] button", { hasText: /approve/i })).toHaveCount(0);
  await report(page, 2);
  const note = page.locator("[data-note]");
  // signed in one place, at the foot of the report (ADR 0244); the box must be ticked: the form will not send without it
  await page.locator("[data-note-sign] button").click();
  await expect(note.locator("[data-note-draft]")).toBeVisible();
  await page.locator("[data-note-read]").check();
  await page.locator("[data-note-sign] button").click();
  await expect(note.locator("[data-note-approved]")).toContainText("Signed by");
  await expect(note.locator("[data-note-signature]")).toContainText("signed as written");
  await expect(page.locator("[data-note-sign]")).toHaveCount(0);
  // the other child's note is still a draft: one signature, one note
  await report(page, 1);
  await expect(page.locator("[data-note] [data-note-draft]")).toBeVisible();
});

test("5. each assessment's row signs its own notes; every note in one list: unsigned first, each opening its child's report to read and sign", async ({ page }) => {
  // the notes are signed from their own assessment's row, its Publish step (ADR 0249: no generic button): "Sign 1 note" opens that one's
  await page.goto(`/children/assessments?class=${encodeURIComponent(SECTION)}`);
  const sign = page.locator(`tr[data-assessment="${key}"] [data-assessment-next]`);
  await expect(sign).toHaveText("Sign 1 note");
  await expect(sign).toHaveAttribute("data-action", "sign");
  await sign.click();
  await expect(page).toHaveURL(/\/children\/assessments\/parent-notes\?assessment=.*state=sign/);
  await expect(page.locator(`[data-note="${kids[ANU]}|${key}"]`)).toHaveCount(1);
  await page.goto("/children/assessments/parent-notes");
  const row = page.locator(`[data-note="${kids[ANU]}|${key}"]`);
  await expect(row).toContainText(ANU);
  await expect(row).toContainText(SECTION);
  await expect(row).toContainText("To read and sign");
  await expect(page.locator(`[data-note="${kids[BEN]}|${key}"]`)).toContainText("Signed");
  await page.goto("/children/assessments/parent-notes?state=sign");
  await expect(page.locator(`[data-note="${kids[BEN]}|${key}"]`)).toHaveCount(0);
  // the filters keep a long list short: a child's name, a class, an assessment
  await page.goto(`/children/assessments/parent-notes?q=${encodeURIComponent(BEN)}`);
  await expect(page.locator(`[data-note="${kids[BEN]}|${key}"]`)).toHaveCount(1);
  await expect(page.locator(`[data-note="${kids[ANU]}|${key}"]`)).toHaveCount(0);
  await page.goto(`/children/assessments/parent-notes?class=${encodeURIComponent(SECTION)}&assessment=${encodeURIComponent(key)}`);
  await expect(page.locator(`[data-note="${kids[ANU]}|${key}"]`)).toHaveCount(1);
  await page.goto("/children/assessments/parent-notes?class=No-such-class");
  await expect(page.locator("[data-note]")).toHaveCount(0);
  await page.goto("/children/assessments/parent-notes?state=sign");
  await page.locator(`[data-note="${kids[ANU]}|${key}"] [data-open-note]`).click();
  await expect(page.locator("[data-note] [data-note-draft]")).toBeVisible();
});

test("6. inside the report: a signed note's words, with who signed; an unsigned draft's words are never printed (ADR 0244)", async ({ page }) => {
  await report(page);
  const href = page.url();
  await page.goto(`${href}/print`);
  const ben = page.locator('[data-child-report="2"] [data-note-in-report="signed"]');
  await expect(ben.locator('[data-box="home"]')).toContainText(`ask ${BEN} to tell you`);
  await expect(ben).not.toContainText("[child]");
  await expect(ben.locator("[data-note-signed-by]")).toContainText("Signed by");
  const anu = page.locator('[data-child-report="1"]');
  await expect(anu.locator('[data-note-in-report="awaiting"]')).toBeVisible();
  await expect(anu).not.toContainText("At the shop");
});
