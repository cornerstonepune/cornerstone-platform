/**
 * U1393 (#1393, ADR 0211, drawing s3) — Curriculum › Studio › one curriculum, running a step: each step the Studio runs shows what it would
 * do and cost, priced by the engine's code (`GET /studio/builds/{id}/steps/{key}/estimate`), with Start; Start begins the step as a
 * background run (`POST /studio/runs`) the step then shows; a running step shows Pause, and Pause (`POST /studio/runs/{id}/pause`) shows
 * it paused; step 6's lessons the checker refused are listed with its reason and "Rewrite · ₹n", priced for that one objective.
 *
 * The copy's engine has no model key, so the run started here is step 5 (code, ₹0: units from the objectives' headings); the running
 * run paused here is one the spec records as already running, as a run started from the Studio is. The spec's build is maths for a grade
 * of its own (U1393), put in the school's curriculum scope while it runs, so the engine's step functions touch only the spec's rows.
 * Checks what a person is shown, never layout.
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { ENGINE_PORT } from "../playwright.config";
import { aPerson } from "./rows";
import { sessionFor } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const GRADE = "U1393";
const FW = "U1393-FW";
const LEAD = { email: "u1393-lead@cornerstone.test", name: "Step Lead", role: "curriculum_lead", classes: [], subjects: [] };
let tenant = "";
let build = "";
let here = "";
let scope: unknown = null;

async function as(browser: Browser, email: string) {
  const c = await browser.newContext({ baseURL: "http://localhost:3100", deviceScaleFactor: 1, viewport: { width: 1440, height: 1000 } });
  await c.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return { c, page: await c.newPage() };
}

/** What the engine prices a step at, asked directly: the number the page must show. */
async function priced(step: string, only?: string): Promise<number> {
  const q = new URLSearchParams({ actor: LEAD.email, ...(only ? { only } : {}) });
  const r = await fetch(`http://127.0.0.1:${ENGINE_PORT}/studio/builds/${build}/steps/${step}/estimate?${q}`, { headers: { "X-Engine-Key": process.env.E2E_ENGINE_KEY! } });
  expect(r.status).toBe(200);
  return ((await r.json()) as { estimate: { rupees: number } }).estimate.rupees;
}
const rupees = (n: number) => `₹${Math.ceil(n).toLocaleString("en-IN")}`;

async function forget() {
  await sql`delete from flow_run where flow = 'curriculum.studio' and request ->> 'build' in (select id::text from curriculum_build where grade = ${GRADE})`;
  await sql`delete from curriculum_build where grade = ${GRADE}`;
  await sql`delete from config where key like 'curriculum.gap.lesson.U1393-%'`;
  await sql`update learning_objective set unit_code = null where code like 'U1393-%'`;
  await sql`delete from curriculum_unit where grade = ${GRADE}`;
  await sql`delete from learning_objective where code like 'U1393-%'`;
  await sql`delete from grade where code = ${GRADE}`;
}

test.beforeAll(async () => {
  [{ id: tenant }] = await sql<{ id: string }[]>`select tenant_id as id from subject where code = 'NUM' limit 1`;
  await forget();
  [{ value: scope }] = await sql<{ value: unknown }[]>`select value from config where tenant_id = ${tenant} and key = 'curriculum.scope'`;
  await sql`update config set value = jsonb_set(value, '{grades}', (value -> 'grades') || ${sql.json([GRADE])}) where tenant_id = ${tenant} and key = 'curriculum.scope'`;
  await sql`insert into grade (tenant_id, code, name, ord) values (${tenant}, ${GRADE}, 'Grade U1393', 993)`;
  // One unit already; objective 1 waits for a unit (step 5 places it), objective 2 sits in the unit with no lesson: the checker refused it.
  await sql`insert into curriculum_unit (tenant_id, code, subject_code, grade, ord, title, status, made_by, checked_by)
    values (${tenant}, 'U1393-U1', 'NUM', ${GRADE}, 1, 'Placeholder unit', 'checked', 'code:units v1', 'checker')`;
  await sql`insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal, source, ord)
    values (${tenant}, 'U1393-LO-1', ${GRADE}, 'Maths', 'NUM', 'Placeholder heading', 'Placeholder objective 1', 's', 'machine', 1)`;
  await sql`insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal, source, ord, unit_code, unit_ord)
    values (${tenant}, 'U1393-LO-2', ${GRADE}, 'Maths', 'NUM', 'Placeholder unit', 'Placeholder objective 2', 's', 'machine', 2, 'U1393-U1', 1)`;
  await sql`insert into config (tenant_id, key, value, description) values (${tenant}, 'curriculum.gap.lesson.U1393-LO-2', ${sql.json("Engage runs 9 min, over the 5-min limit")}, 'test')`;
  [{ id: build }] = await sql<{ id: string }[]>`insert into curriculum_build (tenant_id, subject_code, grade, source_kind, source_ref)
    values (${tenant}, 'NUM', ${GRADE}, 'framework', ${FW}) returning id::text as id`;
  here = `/setup/curriculum/studio/${build}`;
  await aPerson(sql, LEAD);
});

test.afterAll(async () => {
  await forget().catch(() => undefined);
  if (scope) await sql`update config set value = ${sql.json(scope as never)} where tenant_id = ${tenant} and key = 'curriculum.scope'`;
  await sql.end();
});

test("1. step 5 is code: it shows ₹0 before it starts, and Start runs it to done, the unit count rising", async ({ browser }) => {
  const { c, page } = await as(browser, LEAD.email);
  await page.goto(`${here}?step=units`);
  const run = page.locator('[data-run="units"]');
  await expect(run.locator("[data-estimate]")).toContainText("₹0");
  await expect(page.locator('[data-step="units"] [data-count]')).toHaveText("1");
  await page.screenshot({ path: "/mnt/project-files/curriculum-studio/built/s4run-1-estimate.png", fullPage: true });
  await run.getByRole("button", { name: /^Start/ }).click();
  await expect(run.locator("[data-run-state]")).toHaveText("done", { timeout: 15_000 });
  await expect(page.locator('[data-step="units"] [data-count]')).toHaveText("2");
  await c.close();
});

test("2. step 6 shows its price by the engine's code, and the refused lesson with the checker's reason and Rewrite · ₹n", async ({ browser }) => {
  const { c, page } = await as(browser, LEAD.email);
  await page.goto(`${here}?step=lessons`);
  const run = page.locator('[data-run="lessons"]');
  await expect(run.locator("[data-estimate]")).toContainText(rupees(await priced("lessons")));
  const refused = page.locator('[data-refused="U1393-LO-2"]');
  await expect(refused).toContainText("Engage runs 9 min, over the 5-min limit");
  await expect(refused.getByRole("button", { name: `Rewrite · ${rupees(await priced("lessons", "U1393-LO-2"))}` })).toBeVisible();
  await page.screenshot({ path: "/mnt/project-files/curriculum-studio/built/s4run-2-refused.png", fullPage: true });
  await c.close();
});

test("3. a running step shows running with Pause; Pause shows it paused", async ({ browser }) => {
  await sql`insert into flow_run (tenant_id, flow, trigger, request, idempotency_key)
    values (${tenant}, 'curriculum.studio', 'studio:test', ${sql.json({ build, step: "lessons", by: "test", only: [] })}, ${`${build}:lessons`})`;
  const { c, page } = await as(browser, LEAD.email);
  await page.goto(`${here}?step=lessons`);
  const run = page.locator('[data-run="lessons"]');
  await expect(run.locator("[data-run-state]")).toHaveText("running");
  await page.screenshot({ path: "/mnt/project-files/curriculum-studio/built/s4run-3-running.png", fullPage: true });
  await run.getByRole("button", { name: "Pause" }).click();
  await expect(run.locator("[data-run-state]")).toHaveText("paused");
  await expect(run.getByRole("button", { name: "Pause" })).toHaveCount(0);
  await c.close();
});
