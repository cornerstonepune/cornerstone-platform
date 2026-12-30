/**
 * U1397, round 2 of the review (#1397, ADR 0211, drawing s2) — Start a curriculum: every framework the school's library has for the subject
 * is offered (not the first two), the price shows the expected and the worst case, and the strands a person ticks are the ones Start makes
 * the curriculum from, whether or not they pressed "Price the ticked strands" first.
 *
 * The spec's grade (U1398) and frameworks are its own. The copy's engine has no model key, so the curriculum's step 3 stops in the
 * background; the spec reads only the curriculum row Start wrote. Checks what a person is shown or what is made, never layout.
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { aPerson } from "./rows";
import { sessionFor } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const GRADE = "U1398";
const FWS = ["U1398-FW-A", "U1398-FW-B", "U1398-FW-C"];
const STRANDS = ["Number · U1398 counting", "Geometry · U1398 shapes"];
const HERE = "/setup/curriculum/studio/start";
const LEAD = { email: "u1398-lead@cornerstone.test", name: "Strands Lead", role: "curriculum_lead", classes: [], subjects: [] };
let tenant = "";

async function as(browser: Browser, email: string) {
  const c = await browser.newContext({ baseURL: "http://localhost:3100", viewport: { width: 1440, height: 1000 } });
  await c.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return { c, page: await c.newPage() };
}

async function forget() {
  await sql`delete from flow_run where flow = 'curriculum.studio' and request ->> 'build' in (select id::text from curriculum_build where grade = ${GRADE})`;
  await sql`delete from curriculum_build where grade = ${GRADE}`;
  await sql`update learning_objective set unit_code = null, unit_ord = null where band = ${GRADE}`;
  await sql`delete from curriculum_unit where grade = ${GRADE}`;
  await sql`delete from learning_objective where band = ${GRADE}`;
  for (const fw of FWS) {
    await sql`delete from framework_statement where framework_code = ${fw}`;
    await sql`delete from framework where code = ${fw}`;
    await sql`update config set value = value - ${fw} where key = 'stmt.scope'`;
  }
  await sql`update config set value = value - ${GRADE} where key = 'stmt.band_level'`;
  await sql`delete from grade where code = ${GRADE}`;
}

test.beforeAll(async () => {
  [{ id: tenant }] = await sql<{ id: string }[]>`select tenant_id as id from subject where code = 'NUM' limit 1`;
  await forget();
  await sql`insert into grade (tenant_id, code, name, ord) values (${tenant}, ${GRADE}, 'Grade U1398', 998)`;
  await sql`update config set value = value || ${sql.json({ [GRADE]: ["Stage W"] })} where tenant_id = ${tenant} and key = 'stmt.band_level'`;
  for (const fw of FWS) {
    await sql`update config set value = value || ${sql.json({ [fw]: { kinds: ["learning_objective"], levels: ["Stage W"], subject: "NUM" } })} where tenant_id = ${tenant} and key = 'stmt.scope'`;
    await sql`insert into framework (tenant_id, code, name, publisher, kind) values (${tenant}, ${fw}, ${`${fw} framework`}, 'Test', 'international')`;
    for (const [i, strand] of STRANDS.entries()) {
      await sql`insert into framework_statement (tenant_id, framework_code, code, kind, level_code, area, text, ord)
        values (${tenant}, ${fw}, ${`W${i}.01`}, 'learning_objective', 'Stage W', ${strand}, 'Counts and sorts', ${i})`;
    }
  }
  await aPerson(sql, LEAD);
});

test.afterAll(async () => {
  await forget().catch(() => undefined);
  await sql.end();
});

test("1. every framework of the subject in the library is offered, and the price says the worst case too", async ({ browser }) => {
  const { c, page } = await as(browser, LEAD.email);
  await page.goto(`${HERE}?subject=NUM&grade=${GRADE}&source=framework&framework=${FWS[2]}`);
  for (const fw of FWS) await expect(page.locator("[data-source=framework]", { hasText: `${fw} framework` })).toHaveCount(1);
  await expect(page.locator("[data-start-estimate]")).toContainText("at worst");
  await c.close();
});

test("2. Start makes the curriculum from the strands ticked, without pressing Price first", async ({ browser }) => {
  const { c, page } = await as(browser, LEAD.email);
  await page.goto(`${HERE}?subject=NUM&grade=${GRADE}&source=framework&framework=${FWS[0]}`);
  await page.getByRole("checkbox", { name: `Take ${STRANDS[1]}` }).uncheck();
  await page.getByRole("button", { name: "Start · stops for your signature" }).click();
  await expect(page).toHaveURL(/\/setup\/curriculum\/studio\/[0-9a-f-]{36}/);
  const [build] = await sql<{ strands: string[] }[]>`select strands from curriculum_build where grade = ${GRADE} and source_ref = ${FWS[0]}`;
  expect(build.strands).toEqual([STRANDS[0]]);
  await c.close();
});
