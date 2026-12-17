/**
 * The maker (goals/m3-the-maker.yaml): class practice, class assessments and home assessments for any children of a
 * class — one paper for all, the same skill with different questions for each, or each child's own next step — in
 * one screen. Nimish, 2026-09-30: "That should be like an interface in itself".
 *
 * The class is the test's own: three Grade 2 children — one repeating a subtraction mistake, one secure in addition,
 * one with too little work for a paper of their own. Evidence is append-only, so the children are made once and
 * kept; the papers the test makes are removed.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { TEST_STAFF } from "./global-setup";
import { aChildIn, aLine } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "M4-TEST";

type Answer = [skill: string, rung: string, right: boolean, mistakes: string[]];
const CHILDREN: { roll: string; name: string; answers: Answer[] }[] = [
  {
    roll: "1",
    name: "Asha",
    answers: [
      ...Array<Answer>(4).fill(["NUM.OPS.02", "R24", false, ["M_SMALL_FROM_LARGE"]]),
      ...Array<Answer>(2).fill(["NUM.OPS.02", "R24", false, []]),
      ...Array<Answer>(2).fill(["NUM.OPS.02", "R24", true, []]),
    ],
  },
  { roll: "2", name: "Bina", answers: Array<Answer>(10).fill(["NUM.OPS.01", "R22", true, []]) },
  { roll: "3", name: "Chetan", answers: Array<Answer>(2).fill(["NUM.OPS.01", "R22", true, []]) },
];

async function testClass(): Promise<Record<string, string>> {
  const [{ tenant_id }] = await sql<{ tenant_id: string }[]>`select id as tenant_id from tenant limit 1`;
  const ids: Record<string, string> = {};
  for (const c of CHILDREN) {
    const [had] = await sql<{ id: string }[]>`select id from child_now where section = ${SECTION} and roll_no = ${c.roll}`;
    if (had) {
      ids[c.name] = had.id;
      continue;
    }
    const [{ id }] = [{ id: await aChildIn(sql, SECTION, "G2", c.roll) }];
    await sql`insert into pii.child (tenant_id, child_id, first_name) values (${tenant_id}, ${id}, ${c.name})`;
    for (const [skill, rung, right, mistakes] of c.answers) {
      await sql`
        insert into evidence_event (tenant_id, child_id, skill_code, rung_code, correct, misconception_codes, channel,
                                    observed_at, confirmed_by)
        values (${tenant_id}, ${id}, ${skill}, ${rung}, ${right}, ${mistakes}, 'item', now(), 'e2e')`;
    }
    await sql`select rebuild_child_skill_state(${id}::uuid)`;
    ids[c.name] = id;
  }
  return ids;
}

async function clearUp() {
  const children = sql`select id from child_now where section = ${SECTION}`;
  await sql`delete from item_exposure where child_id in (${children})`;
  await sql`delete from sheet_instance where child_id in (${children})`;
  await sql`delete from sheet_template where child_id in (${children})`;
}

let ids: Record<string, string> = {};
test.beforeAll(async () => {
  ids = await testClass();
  await clearUp();
});
test.afterAll(async () => {
  await clearUp();
  await sql.end();
});

const CODES = /\b(R\d{1,2}|X[12]|M_[A-Z0-9_]+|[A-Z]{3}\.[A-Z0-9]+\.[A-Z0-9]+)\b/;

test("an educator picks the kind, the children and the way, sees every paper, makes them, and prints them as one", async ({ page }) => {
  // the maker opens from Make an assessment, its first type chosen (goals/ui2-assessments.yaml; ADR 0249)
  await page.goto("/children/assessments");
  await page.locator("[data-make-open]").click();
  await page.getByRole("region", { name: "Make an assessment" }).getByRole("button", { name: "Choose the class" }).click();
  await expect(page).toHaveURL(/\/children\/assessments\?make=class/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Make papers");
  const form = page.getByRole("form", { name: "Choose the papers" });
  await form.getByLabel("Class").selectOption(SECTION);
  await form.getByRole("button", { name: "Show the class" }).click();

  // every child of the class is ticked to begin with; the educator leaves one out
  for (const name of ["Asha", "Bina", "Chetan"]) await expect(form.getByRole("checkbox", { name })).toBeChecked();
  await form.getByRole("radio", { name: /Class assessment/ }).check();
  await form.getByRole("radio", { name: /One paper for all/ }).check();
  await form.getByRole("checkbox", { name: "Chetan" }).uncheck();
  await aLine(form, 1, "ADDSUB", "SUB.2D2D", "Easy", "5");
  // a name of the educator's own, printed at the top in place of the type (ADR 0249)
  await form.getByLabel("Name on paper").fill("M4 check-in");
  await form.getByRole("button", { name: "See the papers" }).click();

  // every paper is seen before anything is made: the same five questions for both, and no one else
  const papers = page.getByRole("region", { name: "The papers" });
  const table = papers.getByRole("table", { name: "Each child's paper" });
  await expect(table.locator("tbody tr")).toHaveCount(2);
  await expect(table.locator("tbody tr").nth(0)).toContainText("Asha");
  await expect(table.locator("tbody tr").nth(1)).toContainText("Bina");
  await expect(papers.getByRole("list").first().getByRole("listitem")).toHaveCount(5);
  await expect(papers).not.toContainText(CODES);

  await papers.getByRole("button", { name: "Make 2 class assessment papers" }).click();
  // made at Created and opened on its own screen, where the pack is approved
  await expect(page).toHaveURL(/\/children\/assessments\/[^/]+$/);
  const made = await sql<{ name: string; kind: string; approved_by: string | null; items: string }[]>`
    select p.first_name as name, si.kind, si.approved_by, t.item_ids::text as items
    from sheet_instance si join sheet_template t on t.id = si.sheet_template_id join pii.child p on p.child_id = si.child_id
    where si.section = ${SECTION} order by p.first_name`;
  expect(made.map((m) => [m.name, m.kind, m.approved_by])).toEqual([
    ["Asha", "assessment", null],
    ["Bina", "assessment", null],
  ]);
  expect(made[0].items).toBe(made[1].items); // one paper for all: the same questions on both copies
  const titles = await sql<{ title: string | null }[]>`select key ->> 'title' as title from sheet_instance where section = ${SECTION}`;
  expect(titles.map((t) => t.title)).toEqual(["M4 check-in", "M4 check-in"]);
  await expect(page.locator("h1")).toContainText("M4 check-in"); // the assessment is named by it

  // its page says the educator chose it, and what it works on: every maker paper said "chosen from this child's own
  // checked papers" (code review, 2026-09-30; goals/p0-the-maker-makes-what-it-shows.yaml)
  const [{ qr }] = await sql<{ qr: string }[]>`select qr_code as qr from sheet_instance where section = ${SECTION} limit 1`;
  await page.goto(`/worksheets/${qr}`);
  const how = page.getByRole("region", { name: "How it was made" });
  await expect(how).toContainText("5 chosen by their educator — none they had been given before");
  await expect(how).toContainText("2-digit − 2-digit · Easy");
  await expect(how).not.toContainText("own checked papers");
  await page.goBack();

  // approved on its own screen, in the educator's name, then printed as one PDF
  await page.getByRole("button", { name: "Approve the pack" }).click();
  const pdf = await page.request.get((await page.getByRole("link", { name: "Print", exact: true }).getAttribute("href"))!);
  expect(pdf.status(), await pdf.text()).toBe(200);
  expect(pdf.headers()["content-type"]).toContain("application/pdf");
  expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");

  // and in Assessments, ready to hand out: each copy's next step is to put it in once written on
  await page.goto(`/children/assessments?class=${SECTION}&view=table`);
  await expect(page.locator("tr[data-assessment]")).toHaveCount(1);
  await expect(page.locator("tr[data-assessment]")).toContainText("Class assessment"); // the Type column
  await expect(page.locator("tr[data-assessment] a[data-assessment-row]")).toHaveText("M4 check-in"); // read by its own name
  await expect(page.locator("[data-assessment-next]")).toHaveText(/Upload/);
});

test("each child's own next step is shown child by child, and a child with nothing to go on can be given a skill", async ({ page }) => {
  await page.goto(`/children/assessments?make=class&class=${SECTION}`);
  const form = page.getByRole("form", { name: "Choose the papers" });
  await form.getByRole("radio", { name: /Home assessment/ }).check();
  await form.getByRole("radio", { name: /Each child's own next step/ }).check();
  await expect(form.getByLabel("Skill 1")).toBeHidden(); // each child's skill is their own
  await form.getByRole("button", { name: "See the papers" }).click();

  const row = (name: string) => page.locator(`table[aria-label="Each child's paper"] tr[data-child="${ids[name]}"]`);
  await expect(row("Asha")).toContainText("the same mistake more than once");
  await expect(row("Chetan")).toContainText("cannot be made");
  await expect(row("Chetan")).toContainText("no next step to go on yet");
  await expect(page.getByRole("button", { name: /^Make \d+ / })).toBeDisabled();
  // the widest the screen gets — a change for every child — still fits a phone: the table scrolls, not the page
  await page.setViewportSize({ width: 400, height: 860 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, "the page must not scroll sideways").toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.getByLabel("Change Chetan's paper").selectOption(`${ids.Chetan}~ADD.2D2D~Easy`);
  await page.getByRole("button", { name: "See the papers with these changes" }).click();
  await expect(row("Chetan")).toContainText("Chosen by you.");
  // as long as a home paper: the engine's `assemble.items_per_sheet` row, not a number of the website's
  const [{ home }] = await sql<{ home: number }[]>`select value::int as home from config where key = 'assemble.items_per_sheet'`;
  await expect(row("Chetan")).toContainText(`${home} questions`);
  await expect(row("Asha")).toContainText("the same mistake more than once"); // the others stay their own
  await page.getByRole("button", { name: "Make 3 home assessment papers" }).click();
  // made at Created, approved by no one; the pack is approved on its own screen, in the educator's name
  await expect(page).toHaveURL(/\/children\/assessments\/[^/]+$/);
  const count = (approved: boolean) => sql<{ n: number }[]>`
    select count(*)::int as n from sheet_instance where section = ${SECTION} and kind = 'focus' and coalesce(approved_by = ${TEST_STAFF.email}, false) = ${approved}`;
  expect((await count(false))[0].n).toBe(3);
  await page.getByRole("button", { name: "Approve the pack" }).click();
  await expect.poll(async () => (await count(true))[0].n).toBe(3);
});

/** Asha and Bina, the same skill with different questions, seen and not yet made. */
async function seen(page: Page, kind: RegExp) {
  await clearUp();
  await page.goto(`/children/assessments?make=class&class=${SECTION}`);
  const form = page.getByRole("form", { name: "Choose the papers" });
  await form.getByRole("radio", { name: kind }).check();
  await form.getByRole("radio", { name: /Same skill, different questions/ }).check();
  await form.getByRole("checkbox", { name: "Chetan" }).uncheck();
  await aLine(form, 1, "ADDSUB", "SUB.2D2D", "Easy", "3");
  await form.getByRole("button", { name: "See the papers" }).click();
  await expect(page.locator('table[aria-label="Each child\'s paper"] tbody tr')).toHaveCount(2);
  return form;
}

test("a choice changed after the papers are seen stops Make until they are seen again", async ({ page }) => {
  // the papers made are the papers shown: a kind picked after seeing them was made as the old kind, silently
  const form = await seen(page, /Class practice/);
  await expect(page.getByRole("button", { name: "Make 2 class practice papers" })).toBeEnabled();
  await form.getByRole("radio", { name: /Class assessment/ }).check();
  await expect(page.getByRole("button", { name: /^Make \d+ / })).toBeDisabled();
  await expect(page.getByRole("status").filter({ hasText: "You changed what to make" })).toBeVisible();
  await form.getByRole("button", { name: "See the papers" }).click();
  await expect(page.getByRole("button", { name: "Make 2 class assessment papers" })).toBeEnabled();
});

test("a batch the engine refuses comes back as the educator chose it, the children they picked", async ({ page }) => {
  await clearUp();
  await page.goto(`/children/assessments?make=class&class=${SECTION}`);
  const form = page.getByRole("form", { name: "Choose the papers" });
  await form.getByRole("radio", { name: /Home assessment/ }).check();
  await form.getByRole("radio", { name: /Each child's own next step/ }).check();
  await form.getByRole("checkbox", { name: "Chetan" }).uncheck();
  await form.getByRole("button", { name: "See the papers" }).click();
  await expect(page.locator('table[aria-label="Each child\'s paper"] tbody tr')).toHaveCount(2);
  // between seeing and making, Asha's map is cleared, so she has no next step and her paper is refused (a second home
  // assessment in a week no longer is: goals/home-assessment-remake.yaml); the map is derived, and rebuilt after
  await sql`delete from child_skill_state where child_id = ${ids.Asha}`;
  try {
    await page.getByRole("button", { name: "Make 2 home assessment papers" }).click();
    await expect(page.getByText("no next step to go on yet").first()).toBeVisible();
    // Chetan stays unticked and unplanned: a refused batch came back planned for the whole class
    await expect(form.getByRole("checkbox", { name: "Chetan" })).not.toBeChecked();
    await expect(form.getByRole("checkbox", { name: "Bina" })).toBeChecked();
    await expect(page.locator('table[aria-label="Each child\'s paper"] tbody tr')).toHaveCount(2);
  } finally {
    await sql`select rebuild_child_skill_state(${ids.Asha}::uuid)`;
  }
});

test("an engine that does not answer is said on the maker, and the same form sent again makes the papers once", async ({ page }) => {
  test.setTimeout(150_000);
  await seen(page, /Class practice/);
  // the engine waits on a table the page itself never reads: it is slow, the website is not
  const tx = await sql.reserve();
  try {
    await tx`begin`;
    await tx`lock table item_exposure in access exclusive mode`;
    await page.getByRole("button", { name: "Make 2 class practice papers" }).click();
    // the make gives up after the engine's 30 s, and says the papers may have been made; the plan, after the page's 8 s
    await expect(page.getByText("may only have been slow")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(/The engine did not answer within \d+ seconds/)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Make papers"); // the maker, not an error page
  } finally {
    await tx`rollback`;
    tx.release();
  }
  await page.reload();
  await page.getByRole("button", { name: "Make 2 class practice papers" }).click();
  await expect(page).toHaveURL(/\/children\/assessments\/[^/]+$/, { timeout: 60_000 });
  const [{ n }] = await sql<{ n: number }[]>`
    select count(*)::int as n from sheet_instance where section = ${SECTION} and kind = 'practice'`;
  expect(n, "sent twice, made once").toBe(2);
});
