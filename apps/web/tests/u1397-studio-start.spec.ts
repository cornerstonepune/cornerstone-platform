/**
 * U1397 (#1397, ADR 0211, drawing s2) — Curriculum › Studio › Start a curriculum: subject and grade, the source (a framework already in the
 * school's library, or the school's own objectives), the strands, and the code's estimate for steps 3 to 5 (`GET /studio/start/estimate`);
 * Start (`POST /studio/builds`) makes the curriculum and opens it, its steps 3 to 5 running in the background and stopping at gate 1.
 *
 * The copy's engine has no model key, so the curriculum started here is from the school's own objectives, already written: step 3 has no line
 * to write, step 4 no framework to link to, step 5 (code) orders them into a unit. The framework shown is the spec's own, for maths in a grade
 * of its own (U1397), so nothing here touches the school's rows. Checks what a person is shown or refused, never layout.
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { ENGINE_PORT } from "../playwright.config";
import { aPerson } from "./rows";
import { sessionFor } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const GRADE = "U1397";
const FW = "U1397-FW";
const STRAND = "Number · U1397 counting";
const HERE = "/setup/curriculum/studio/start";
const LEAD = {
  email: "u1397-lead@cornerstone.test",
  name: "Start Lead",
  role: "curriculum_lead",
  classes: [],
  subjects: [],
};
const OFFICE = {
  email: "u1397-office@cornerstone.test",
  name: "Start Office",
  role: "office",
  classes: [],
  subjects: [],
};
let tenant = "";

async function as(browser: Browser, email: string) {
  const c = await browser.newContext({
    baseURL: "http://localhost:3100",
    deviceScaleFactor: 1,
    viewport: { width: 1440, height: 1000 },
  });
  await c.addCookies([
    {
      name: "cs_staff",
      value: sessionFor(email),
      domain: "localhost",
      path: "/",
      httpOnly: true,
      secure: false,
      sameSite: "Lax",
    },
  ]);
  return { c, page: await c.newPage() };
}

async function forget() {
  await sql`delete from flow_run where flow = 'curriculum.studio' and request ->> 'build' in (select id::text from curriculum_build where grade = ${GRADE})`;
  await sql`delete from curriculum_build where grade = ${GRADE}`;
  await sql`update learning_objective set unit_code = null, unit_ord = null where code like 'U1397-%'`;
  await sql`delete from curriculum_unit where grade = ${GRADE}`;
  await sql`delete from learning_objective where code like 'U1397-%'`;
  await sql`delete from framework_statement where framework_code = ${FW}`;
  await sql`delete from framework where code = ${FW}`;
  await sql`update config set value = value - ${GRADE} where key = 'stmt.band_level'`;
  await sql`update config set value = value - ${FW} where key = 'stmt.scope'`;
  await sql`delete from grade where code = ${GRADE}`;
}

/** What the engine prices Start at for this choice, asked directly: the number the page must show. */
async function priced(params: Record<string, string>): Promise<number> {
  const q = new URLSearchParams({ actor: LEAD.email, ...params });
  const r = await fetch(`http://127.0.0.1:${ENGINE_PORT}/studio/start/estimate?${q}`, { headers: { "X-Engine-Key": process.env.E2E_ENGINE_KEY! } });
  expect(r.status).toBe(200);
  return ((await r.json()) as { estimate: { rupees: number } }).estimate.rupees;
}
const rupees = (n: number) => `₹${Math.ceil(n).toLocaleString("en-IN")}`;

test.beforeAll(async () => {
  [{ id: tenant }] = await sql<{ id: string }[]>`select tenant_id as id from subject where code = 'NUM' limit 1`;
  await forget();
  await sql`insert into grade (tenant_id, code, name, ord) values (${tenant}, ${GRADE}, 'Grade U1397', 997)`;
  await sql`update config set value = value || ${sql.json({ [GRADE]: ["Stage U"] })} where tenant_id = ${tenant} and key = 'stmt.band_level'`;
  await sql`update config set value = value || ${sql.json({ [FW]: { kinds: ["learning_objective"], levels: ["Stage U"], subject: "NUM" } })} where tenant_id = ${tenant} and key = 'stmt.scope'`;
  await sql`insert into framework (tenant_id, code, name, publisher, kind) values (${tenant}, ${FW}, 'U1397 framework', 'Test', 'international')`;
  for (const [code, ord] of [
    ["U1Nc.01", 1],
    ["U1Nc.02", 2],
    ["U2Nc.01", 3],
  ] as const) {
    await sql`insert into framework_statement (tenant_id, framework_code, code, kind, level_code, area, text, ord)
      values (${tenant}, ${FW}, ${code}, 'learning_objective', ${code.startsWith("U1") ? "Stage U" : "Stage V"}, ${STRAND}, 'Counts on in tens', ${ord})`;
  }
  // The school's own objectives for the grade, already written, under one heading.
  for (const n of [1, 2]) {
    await sql`insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal, source, ord)
      values (${tenant}, ${`U1397-LO-${n}`}, ${GRADE}, 'Maths', 'NUM', 'Counting in tens', ${`The child counts on in tens from ${n}0.`}, 'Foundational', 'school', ${n})`;
  }
  await aPerson(sql, LEAD);
  await aPerson(sql, OFFICE);
});

test.afterAll(async () => {
  await forget().catch(() => undefined);
  await sql.end();
});

test("1. the library's framework shows its statements, the levels the grade uses, its strands and the code's estimate for steps 3 to 5", async ({
  browser,
}) => {
  const { c, page } = await as(browser, LEAD.email);
  await page.goto(`${HERE}?subject=NUM&grade=${GRADE}&source=framework&framework=${FW}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Start a curriculum");
  const card = page.locator("[data-source=framework]", {
    hasText: "U1397 framework",
  });
  await expect(card).toContainText("3 statements");
  await expect(card).toContainText("Grade U1397 uses Stage U (2 statements)");
  const strand = page.locator("[data-strand]", { hasText: STRAND });
  await expect(strand).toContainText("U1Nc");
  await expect(strand.locator("[data-statements]")).toHaveText("2");
  await expect(strand.locator("[data-objectives]")).toHaveText("0");
  const est = await priced({
    subject: "NUM",
    grade: GRADE,
    source_kind: "framework",
    source_ref: FW,
  });
  await expect(page.locator("[data-start-estimate]")).toContainText(`${rupees(est)} (2 statements)`);
  await expect(page.getByRole("button", { name: "Start · stops for your signature" })).toBeVisible();
  await c.close();
});

test("2. Start from the school's own objectives makes the curriculum, opens it, and its steps run to gate 1 and stop", async ({ browser }) => {
  const { c, page } = await as(browser, LEAD.email);
  await page.goto(`${HERE}?subject=NUM&grade=${GRADE}&source=objectives`);
  await expect(page.locator("[data-source=objectives]")).toContainText("Grade U1397 Maths: 2 objectives in 0 units");
  await page.getByRole("button", { name: "Start · stops for your signature" }).click();
  await expect(page).toHaveURL(/\/setup\/curriculum\/studio\/[0-9a-f-]{36}/);
  const [build] = await sql<{ id: string; source_kind: string }[]>`select id::text as id, source_kind from curriculum_build where grade = ${GRADE}`;
  expect(build.source_kind).toBe("objectives");
  await expect
    .poll(
      async () =>
        (
          await sql`select 1 from flow_run where flow = 'curriculum.studio' and request ->> 'build' = ${build.id} and request ->> 'step' = 'units' and status = 'ok'`
        ).length,
      { timeout: 20_000 },
    )
    .toBe(1);
  const later =
    await sql`select 1 from flow_run where flow = 'curriculum.studio' and request ->> 'build' = ${build.id} and request ->> 'step' not in ('objectives', 'units')`;
  expect(later.length).toBe(0); // step 4 had no framework to link to; gate 1 and everything after it waits
  await c.close();
});

test("3. a second start of the same curriculum is refused: the page names the one already being built", async ({ browser }) => {
  const { c, page } = await as(browser, LEAD.email);
  await page.goto(`${HERE}?subject=NUM&grade=${GRADE}&source=objectives`);
  await expect(page.locator("[data-start-estimate]")).toContainText("already being built");
  await expect(page.getByRole("button", { name: "Start · stops for your signature" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Open it" })).toHaveAttribute("href", /\/setup\/curriculum\/studio\/[0-9a-f-]{36}/);
  await c.close();
});

test("4. the office, which holds no curriculum right, is refused", async ({ browser }) => {
  const { c, page } = await as(browser, OFFICE.email);
  await page.goto(`${HERE}?subject=NUM&grade=${GRADE}`);
  await expect(page.getByRole("heading", { name: "Not yours to open" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start · stops for your signature" })).toHaveCount(0);
  await c.close();
});
