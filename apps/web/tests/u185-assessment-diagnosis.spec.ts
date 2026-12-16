/**
 * U185 — an assessment's report diagnoses before it counts (ADR 0182, regrouped by ADR 0203: Nimish 10 Dec card "Yes, replace u185").
 * For one child: a boxed page whose parts are the objectives the answers reach (else the rung's skill; never "legacy"), each got it on
 * this paper / getting there / keep working on it; each named mistake shown with the child's own question and answer and one thing to
 * try, never the school list's stock example; a pattern when seen `state.repeat_min` times, else maybe a slip. For the class: who to
 * teach again in small groups, and one row a child. Words from the school's rows. *
 * A class of the spec's own (U185-DIAG, Grade 2), one class assessment of a library worksheet with two question types (A, B), three
 * questions of each read on each copy, mistakes M and N from the school's list:
 *   Sr. No. 1 — A right ×3, B right ×3                       (signed off)
 *   Sr. No. 2 — A right ×3, B wrong M "5", wrong M "6", blank (signed off)
 *   Sr. No. 3 — A right, wrong N "9", right; B right ×3       (signed off)
 *   Sr. No. 4 — A right, one answer waiting for a person       (not signed off)
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { FAKE_FIRST_NAMES } from "./fake-names";
import { aClass, aReadPaper, type Read } from "./rows";
import { isoWeek } from "../lib/week";

test.use({ viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "U185-DIAG";
const BOARD = `/children/assessments?class=${SECTION}`;
const [ANU, BEN, CIA, DEV] = FAKE_FIRST_NAMES;
const QR = { 1: "CS185A01", 2: "CS185A02", 3: "CS185A03", 4: "CS185A04" } as const;
type Mistake = { code: string; name: string; description: string; repair_hint: string };
let M: Mistake, N: Mistake;
let A = { code: "", words: "" };
let SET = "";
let SA = "", SB = ""; // the rung skill names of A's and B's questions: the parts while no objective is linked

test.beforeAll(async () => {
  const kids = await aClass(sql, SECTION, "G2", [ANU, BEN, CIA, DEV]);
  const [{ tenant }] = await sql<{ tenant: string }[]>`select tenant_id as tenant from child_now where id = ${kids[ANU]}`;
  // a library worksheet of Grade 2 whose questions are of at least two types, three of each
  const [ws] = await sql<{ id: string; set: string; a: string; b: string; a_items: string[]; b_items: string[] }[]>`
    with q as (
      select t.id, t.skill_set_code as set, t.code, i.template, array_agg(i.id order by u.o) as items
      from sheet_template t, unnest(t.item_ids) with ordinality u(id, o) join item i on i.id = u.id
      where t.source = 'library' and t.retired_at is null and t.band = 'G2'
      group by t.id, t.skill_set_code, t.code, i.template having count(*) >= 3)
    select x.id, x.set, x.template as a, y.template as b, x.items[1:3] as a_items, y.items[1:3] as b_items
    from q x join q y on y.id = x.id and y.template > x.template
    order by x.code limit 1`;
  if (!ws) throw new Error("needs a library worksheet of Grade 2 with two question types, three questions each");
  const words = async (code: string) => (await sql<{ words: string }[]>`select words from question_type where code = ${code}`)[0]?.words ?? code;
  SET = ws.set;
  A = { code: ws.a, words: await words(ws.a) };
  [M, N] = await sql<Mistake[]>`select code, name, description, repair_hint from misconception
                                 where description <> '' and repair_hint <> '' order by code limit 2`;
  const skillOf = async (id: string) => (await sql<{ name: string }[]>`select s.name from item i join skill s on s.tenant_id = i.tenant_id and s.rung_code = i.rung_code where i.id = ${id} order by s.code limit 1`)[0]?.name ?? "Other questions";
  [SA, SB] = [await skillOf(ws.a_items[0]), await skillOf(ws.b_items[0])];
  const items = [...ws.a_items, ...ws.b_items];
  const by = "e2e@cornerstone.test";
  const R: Read = { status: "correct", key: true };
  const copies: [keyof typeof QR, string, Read[], boolean][] = [
    [1, kids[ANU], [R, R, R, R, R, R], true],
    [2, kids[BEN], [R, R, R, { status: "wrong", read: "5", checkedBy: by }, { status: "wrong", read: "6", checkedBy: by }, { status: "blank", checkedBy: by }], true],
    [3, kids[CIA], [R, { status: "wrong", read: "9", checkedBy: by }, R, R, R, R], true],
    [4, kids[DEV], [R, { status: "needs_teacher", read: "7", why: "under the confidence floor" }], false],
  ];
  for (const [roll, child, reads, signOff] of copies) {
    const qr = QR[roll];
    await sql`
      insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, week, section, kind, print_status, approved_by, approved_at)
      select ${tenant}, ${qr}, ${ws.id}, ${child}, to_date(${isoWeek()}, 'IYYY-"W"IW'), ${SECTION}, 'assessment', 'printed', 'u185', now()
      where not exists (select 1 from sheet_instance where qr_code = ${qr})`;
    // signed off once: evidence is append-only, so a second run reads the first run's papers
    const [done] = await sql`select 1 from sheet_instance si join capture c on c.sheet_instance_id = si.id and c.superseded_by is null
                             join item_result r on r.capture_id = c.id and r.state = 'confirmed' where si.qr_code = ${qr} limit 1`;
    if (done) continue;
    const p = await aReadPaper(sql, { qr, child, template: ws.id, items: items.slice(0, reads.length), reads });
    if (roll === 2) await sql`update item_result set misconception_codes = ${[M.code]} where id = any(${[p.results[3], p.results[4]]}::uuid[])`;
    if (roll === 3) await sql`update item_result set misconception_codes = ${[N.code]} where id = ${p.results[1]}`;
    if (signOff) await sql`select confirm_results(${child}::uuid, ${by}, ${p.capture}::uuid)`;
  }
});
test.afterAll(async () => {
  await sql.end();
});

async function assessmentPage(page: Page): Promise<string> {
  await page.goto(BOARD);
  // the paper's name in the one table opens its own page (ADR 0213 batch B2)
  const href = (await page.locator("a[data-assessment-row]").first().getAttribute("href"))!;
  expect(href).toMatch(/^\/children\/assessments\/assessment~U185-DIAG~/);
  return href;
}

test("1. a child's report leads with each part of the paper, named by skill or objective, never by question type", async ({ page }) => {
  await page.goto(`${await assessmentPage(page)}/report/2`);
  await expect(page.locator("[data-summary]")).toBeVisible();
  await expect(page.locator('[data-stat="right"]')).toContainText("3 of 6");
  if (SA !== SB) {
    await expect(page.locator('[data-verdict="got-it"]').filter({ hasText: SA })).toContainText("3 of 3");
    await expect(page.locator('[data-verdict="not-yet"]').filter({ hasText: SB })).toContainText("0 of 3");
  } else await expect(page.locator('[data-verdict="getting-there"]').filter({ hasText: SA })).toContainText("3 of 6");
  // never the code of a question type, never the words the school does not use of a child
  await expect(page.locator("main")).not.toContainText(/\blegacy\b/i);
  await expect(page.locator("main")).not.toContainText(/\b(good|bad|weak|poor) at\b/i);
  // three parts in order (Nimish, 16 Dec 2026, ADR 0244): the summary, what the answers tell us, then every question
  expect(await page.locator("[data-part-of-report]").evaluateAll((els) => els.map((e) => e.getAttribute("data-part-of-report")))).toEqual(["summary", "tells", "questions"]);
  const facts = page.locator("[data-facts]");
  await expect(facts.locator('[data-fact="questions"]')).toHaveText("6");
  await expect(facts.locator('[data-fact="right"]')).toHaveText("3");
  await expect(facts.locator('[data-fact="not-right"]')).toContainText("3");
  await expect(facts.locator('[data-fact="not-right"]')).toContainText("1 left blank");
  // what the paper shows, as a parent reads it: patterns by kind of question and the mistake to watch, counted from the marks;
  // each skill's own wording is folded away (Nimish, 16 Dec 2026)
  await expect(page.locator("[data-patterns]")).toBeVisible();
  await expect(page.locator('[data-pattern-line="watch"]')).toContainText(M.name.charAt(0).toLowerCase() + M.name.slice(1));
  await expect(page.locator('[data-box="checks"] summary')).toContainText("Each skill this paper checked");
  const order = await page.locator("[data-summary], [data-patterns], [data-verdict], [data-answer]").evaluateAll((els) => els.map((e) => (e.hasAttribute("data-answer") ? "evidence" : "diagnosis")));
  expect(order.indexOf("evidence")).toBeGreaterThan(order.lastIndexOf("diagnosis"));
});

test("1b. every question in one table: the right answer, what the child wrote, the likely mistake worked back, what it tells us", async ({ page }) => {
  await page.goto(`${await assessmentPage(page)}/report/2`);
  const rows = page.locator("[data-answer]");
  await expect(rows).toHaveCount(6);
  const wrong = rows.filter({ has: page.locator(`[data-mistake="${M.code}"]`) });
  await expect(wrong).toHaveCount(2);
  const first = wrong.first();
  await expect(first).toContainText(/✗ (5|6)/);
  await expect(first.locator(`[data-mistake="${M.code}"]`)).toContainText(M.name);
  // twice on one paper is a pattern
  await expect(first.locator(`[data-mistake="${M.code}"]`)).toContainText("Seen 2 times");
  // what it tells us: the school's own words for the mistake and one thing to try
  await expect(first).toContainText(M.description);
  await expect(first).toContainText(M.repair_hint);
  // a blank is said as a blank, never as a mistake
  await expect(rows.filter({ has: page.locator('[data-mark="blank"]') })).toContainText("Left blank");
});

test("1c. seen once is said as maybe a slip, not a pattern", async ({ page }) => {
  await page.goto(`${await assessmentPage(page)}/report/3`);
  await expect(page.locator(`[data-answer] [data-mistake="${N.code}"]`)).toContainText("slip");
});

test("1e. once a question kind is linked to an objective (live), its answers count under that objective, named in full", async ({ page }) => {
  const [lo] = await sql<{ tenant: string; code: string; title: string }[]>`
    select tenant_id as tenant, code, title from learning_objective where band = 'G2' order by code limit 1`;
  const [st] = await sql<{ id: string }[]>`select id from staff where tenant_id = ${lo.tenant} order by id limit 1`;
  const [link] = await sql<{ id: string }[]>`
    insert into question_objective (tenant_id, skill_set_code, template, lo_code, status, made_by, checked_by, signed_by, signed_at)
    values (${lo.tenant}, ${SET}, ${A.code}, ${lo.code}, 'live', 'u185 linker', 'u185 checker', ${st.id}, now())
    on conflict do nothing returning id`;
  expect(link, "this question kind had no link before the test (a link left behind by another test is a fault, not a skip)").toBeTruthy();
  try {
    await page.goto(`${await assessmentPage(page)}/report/2`);
    const part = page.locator(`[data-part="${lo.code}"]`);
    await expect(part).toContainText(lo.title.replace(/\.$/, ""));
    await expect(part).toContainText("3 of 3");
  } finally {
    await sql`delete from question_objective where id = ${link.id}`;
  }
});

test("2. the class report: small groups to teach next and one row a child, never a ranking; a paper not signed off is in neither", async ({ page }) => {
  await page.goto(`${await assessmentPage(page)}/report`);
  await expect(page.locator("[data-summary]")).toBeVisible();
  expect(await page.locator("[data-child-row]").evaluateAll((rs) => rs.map((r) => r.getAttribute("data-child-row")))).toEqual(["1", "2", "3"]);
  await expect(page.locator('[data-child-row="2"]')).toContainText(M.name);
  if (SA !== SB) await expect(page.locator(`[data-teach="part:skill:${SB}"]`)).toContainText("Sr. No. 2");
  await expect(page.locator("[data-teach]").filter({ hasText: "Sr. No. 4" })).toHaveCount(0);
  await expect(page.locator("[data-teach]").filter({ hasText: /Sr\. No\. 1\b/ })).toHaveCount(0);
});
