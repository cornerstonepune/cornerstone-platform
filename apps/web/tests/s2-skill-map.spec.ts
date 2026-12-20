/**
 * Step 2 — the Skill Map as outcomes (goals/s2-skill-map-outcomes.yaml).
 *
 * Nimish, 2026-09-21: "the outcome needs to be articulated as a skill, not like two-digit addition
 * up to 10", and of the list under the map, "what's the point of listing all these things? It's not
 * even properly linked". Every skill is led by what the child can do; every link goes somewhere.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClass, aWaitingSkill } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
// A skill is taught in a class (`skill_taught_in`), so with no class on the roll every skill page says "Not taught yet"
// beside the notice a test waits for: the class is this spec's own, as a fresh copy has none (`bin/testdb fresh`).
test.beforeAll(async () => {
  await aClass(sql, "S2-TEST", "G2", ["Asha"]);
});
test.afterAll(async () => sql.end());

type Skill = {
  code: string;
  outcome: string;
  name: string;
  band: string;
  words: Record<string, { words: string }>;
};
const LEVELS = ["Easy", "Medium", "Hard", "Advance"];
// A code a teacher should never have to read: a skill set, a rung, a mistake.
const CODE = /\b([A-Z]{2,}\.[A-Z0-9_.]+|R\d{1,2}|X[12]|M_[A-Z0-9_]+)\b/;

const skills = () => sql<Skill[]>`
  select s.code, s.learning_objective as outcome, s.name, s.grade as band, s.difficulty as words
  from skill s
  where s.taught
  order by s.ladder_order nulls last, s.code`;

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, "page must not scroll sideways").toBeLessThanOrEqual(1);
}

/** Every skill link of the Curriculum table, page by page (ten rows to a page, so a long list is read in turns). */
async function skillLinks(page: Page, query = "") {
  const hrefs: string[] = [];
  const table = page.getByRole("table", { name: "The curriculum" });
  for (let n = 1; n < 40; n++) {
    await page.goto(`/setup/curriculum/skills?${query}&page=${n}`);
    await table.locator("tbody tr").first().waitFor();
    for (const a of await table.locator("tbody tr a").all())
      hrefs.push((await a.getAttribute("href"))!);
    if (!(await page.getByRole("link", { name: /Later/ }).count())) break;
  }
  return hrefs;
}

test("the map lists every skill, a row each, led by what the child can do, and no list that goes nowhere", async ({
  page,
}) => {
  const all = await skills();
  await page.goto("/setup/curriculum/skills");
  const table = page.getByRole("table", { name: "The curriculum" });
  await expect(table).toBeVisible();
  const hrefs = await skillLinks(page);
  // each skill is led by what the child can do, and that sentence opens its page, under every grade that holds a level of it
  for (const s of all) expect(hrefs, s.code).toContain(`/setup/skill-sets/${s.code}`);
  for (const h of hrefs) expect(h).toMatch(/^\/setup\/skill-sets\//);
  await expect(page.getByText("Registry skills")).toHaveCount(0);
  const tables = await page
    .getByRole("main")
    .getByRole("table")
    .allInnerTexts();
  expect(tables.join("\n")).not.toMatch(CODE);
});

test("every kind of link on the Curriculum opens", async ({ page }) => {
  // one request for each kind of link, one after another: about 30 s on a small runner, the default budget, so it fails by a
  // second on a slow one (clean main took 31 s on a fresh database, 2026-10-26); the pages are not slow, the sum is
  test.setTimeout(120_000);
  // the counts (a skill's worksheets, a level's questions in the bank) are behind "Question bank details"
  await page.goto("/setup/curriculum/skills?details=1");
  await page.getByRole("button", { name: "Open everything" }).click();
  await expect(page.locator('tbody tr[data-depth="3"]').first()).toBeVisible();
  const hrefs = await page
    .getByRole("main")
    .locator("a[href]")
    .evaluateAll((as) => [
      ...new Set(
        as.map(
          (a) => (a as HTMLAnchorElement).getAttribute("href")!.split("#")[0],
        ),
      ),
    ]);
  expect(hrefs.length).toBeGreaterThan(17);
  // every kind of link, once: a skill's page, its worksheets, a level's questions in the bank
  const seen = new Set<string>();
  const sample = hrefs.filter((h) => {
    // one of each kind: a worksheet of each level, and a link that differs only in its query once
    const kind = h.startsWith("/worksheets/")
      ? h.replace(/\d+$/, "")
      : h.replace(/=[^&]*/g, "=");
    if (seen.has(kind)) return false;
    seen.add(kind);
    return true;
  });
  for (const href of sample) {
    const res = await page.request.get(href);
    expect(res.status(), href).toBe(200);
  }
});

test("every skill page shows each level in a sentence with a real question, its kinds, mistakes and worksheets", async ({
  page,
}) => {
  // one skill page after another: 49 taught skills since the geometry and G1 banks (ADRs 0244, 0245), about 1-3 s each
  // on a small runner, so the sum passes the 30 s default; the pages are not slow, the sum is (as "every kind of link" above)
  test.setTimeout(240_000);
  for (const s of await skills()) {
    await page.goto(`/setup/skill-sets/${s.code}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(s.outcome);
    const levels = LEVELS.filter((d) => s.words[d]); // a skill may define fewer than four (1-digit − 1-digit)
    for (const d of levels) {
      const card = page.getByRole("region", { name: d, exact: true });
      await expect(card.getByRole("heading", { name: d })).toBeVisible();
      await expect(card).toContainText(s.words[d].words);
      await expect(card.getByText("For example")).toBeVisible();
    }
    await expect(
      page
        .getByRole("table", { name: "Kinds of question" })
        .locator("tbody tr")
        .first(),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Mistakes it watches for" }),
    ).toBeVisible();
    await expect(page.locator("#worksheets")).toBeVisible();
    // The lead of the page — its heading and the four levels — never shows a code.
    const lead = [await page.getByRole("heading", { level: 1 }).innerText()];
    for (const d of levels)
      lead.push(
        await page
          .getByRole("region", { name: d, exact: true })
          .locator("h3, p")
          .first()
          .innerText(),
      );
    expect(lead.join(" "), s.code).not.toMatch(CODE);
  }
});

test("changing a skill's words saves them and sends the skill back for approval", async ({
  page,
}) => {
  const [before] =
    await sql`select name, learning_objective, difficulty, status, ratified_by from skill where code = 'ADD.2D2D'`;
  const easy =
    "A 2-digit number plus a 1-digit number, one regroup in the ones, total under 100 (edited by a test).";
  const putBack = await aWaitingSkill(sql, "ADD.2D2D");
  try {
    // the page live first: a box filled before the page's script takes over is put back to its printed words, and the
    // typing lands in front of them (CI, 2026-10-11: the words saved as the new ones followed by the old)
    await page.goto("/skill-sets/ADD.2D2D/edit", { waitUntil: "networkidle" });
    await page.getByLabel("Easy").fill(easy);
    await expect(page.getByLabel("Easy")).toHaveValue(easy);
    await page.getByRole("button", { name: "Save the words" }).click();
    await expect(page.getByRole("status")).toContainText("Saved");
    const [after] = await sql<
      {
        status: string;
        difficulty: Record<string, { words: string; check: unknown }>;
      }[]
    >`
      select status, difficulty from skill where code = 'ADD.2D2D'`;
    expect(after.difficulty.Easy.words).toBe(easy);
    expect(after.difficulty.Easy.check).toEqual(before.difficulty.Easy.check);
    expect(after.status).toBe("draft");

    await page.getByRole("button", { name: /^Approve, as / }).click();
    await expect(page.getByRole("status")).toContainText("Approved as written");
    const [approved] = await sql<{ status: string; ratified_by: string }[]>`
      select status, ratified_by from skill where code = 'ADD.2D2D'`;
    expect(approved).toEqual({
      status: "ratified",
      ratified_by: "End-to-end test",
    });
  } finally {
    // Two statements: putting the words back is itself a content change, which withdraws approval.
    await sql`update skill set name = ${before.name}, learning_objective = ${before.learning_objective},
              difficulty = ${sql.json(before.difficulty)} where code = 'ADD.2D2D'`;
    await sql`update skill set status = ${before.status}, ratified_by = ${before.ratified_by} where code = 'ADD.2D2D'`;
    await putBack();
  }
});

test("every waiting skill is approved from one page, in the approver's name", async ({
  page,
}) => {
  const before = await sql<
    { code: string; status: string; ratified_by: string | null }[]
  >`
    select code, status, ratified_by from skill order by code`;
  const [table] = await sql<
    { value: unknown }[]
  >`select value from config where key = 'skills.charges_by_kind.approved'`;
  try {
    await sql`update config set value = '{}'::jsonb where key = 'skills.charges_by_kind.approved'`;
    await sql`update skill set status = 'ratified', ratified_by = 'someone earlier'`;
    await sql`update skill set status = 'draft', ratified_by = null where code in ('ADD.1D1D', 'SUB.1D1D')`;
    await page.goto("/setup/curriculum/skills");
    await page.getByRole("link", { name: "Read and approve →" }).click();
    await expect(page).toHaveURL(/\/setup\/curriculum\?approve=1$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Skills to approve",
    );
    // the table of what a mistake charges waits beside them (step 8b), approved by a press of its own: a press meant
    // for some skills never approves it (goals/ui6a-approve-filtered.yaml)
    await expect(
      page.getByText("What a wrong answer counts against", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", {
        name: "Approve this table as written, as End-to-end test",
      })
      .click();
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "What a wrong answer counts against is approved" }),
    ).toBeVisible();
    // each skill is approved on its own, opened on the right (page charter Part C): there is no button over all of them
    await expect(page.getByRole("button", { name: /Approve all|Approve these/ })).toHaveCount(0);
    for (const code of ["ADD.1D1D", "SUB.1D1D"]) {
      await page.locator(`tr[data-row="${code}"] [data-row-link]`).click();
      await expect(page.locator("[data-block=DetailPanel]")).toHaveAttribute("data-open", `skill:${code}`);
      await page.locator("[data-block=DetailPanel] [data-approve]").click();
      await expect(page.locator(`tr[data-row="${code}"]`)).toHaveCount(0);
    }
    // every skill is approved: none is left to read
    await expect(page.getByText("Nothing to approve")).toBeVisible();
    const [approved] = await sql<{ by: string; same: boolean }[]>`
      select a.value ->> 'by' as by, (a.value -> 'table') = t.value as same
      from config a, config t where a.key = 'skills.charges_by_kind.approved' and t.key = 'skills.charges_by_kind'`;
    expect(approved).toEqual({ by: "End-to-end test", same: true });
    const rows = await sql<{ code: string; ratified_by: string }[]>`
      select code, ratified_by from skill where code in ('ADD.1D1D', 'SUB.1D1D') and status = 'ratified' order by code`;
    expect(rows).toEqual([
      { code: "ADD.1D1D", ratified_by: "End-to-end test" },
      { code: "SUB.1D1D", ratified_by: "End-to-end test" },
    ]);
  } finally {
    for (const b of before) {
      await sql`update skill set status = ${b.status}, ratified_by = ${b.ratified_by} where code = ${b.code}`;
    }
    await sql`update config set value = ${sql.json((table?.value ?? {}) as never)} where key = 'skills.charges_by_kind.approved'`;
  }
});

test("the map and a skill page fit a phone", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 860 });
  for (const path of [
    "/",
    "/setup/skill-sets/SUB.2D2D",
    "/setup/curriculum?approve=1",
    "/skill-sets/SUB.2D2D/edit",
  ]) {
    await page.goto(path, { waitUntil: "networkidle" });
    await noSidewaysScroll(page);
  }
});
