/**
 * U222 — SO-bulk-upload, /setup/curriculum/upload and /setup/curriculum/upload/activities (ADR 0220). Checks, never layout:
 *   1 Curriculum's Upload tab opens the objectives upload; each template downloads with its columns in order, the ones that must be filled first
 *   2 a coordinator's objectives file is checked row by row, nothing is written, then saving adds the new objective as a person's
 *   3 an activities file adds a new activity tied to that objective and fills only the empty field of one already there
 *   4 an educator is refused at the upload: only a coordinator uploads curriculum
 * Its own objective and activities, new for each run and taken out after: fake names, placeholder emails, made-up titles.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import postgres from "postgres";
import { FAKE_STAFF } from "./fake-names";
import { sessionFor } from "./inventory-fixtures";
import { aPerson } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const RUN = Date.now().toString(36);
const COORD = { email: `u222-coordinator-${RUN}@cornerstone.test`, name: FAKE_STAFF[3], role: "coordinator", classes: [], subjects: [] };
const EDUCATOR = { email: `u222-educator-${RUN}@cornerstone.test`, name: FAKE_STAFF[2], role: "educator", classes: [], subjects: [] };
const TITLE = `Reads a made-up poem aloud ${RUN}`;
const OLD = { code: `ACT-G2-T${RUN.toUpperCase()}`, name: `U222 Poem walk ${RUN}` };
const NEW_ACT = `U222 Rhyme hunt ${RUN}`;
let tenant = "";

const as = async (browser: Browser, email: string): Promise<Page> => {
  const context = await browser.newContext({ baseURL: "http://localhost:3100", viewport: { width: 1440, height: 1000 } });
  await context.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return context.newPage();
};
const line = (page: Page, n: number) =>
  page.getByRole("region", { name: "Rows in the file" }).getByRole("row").filter({ has: page.getByRole("cell", { name: String(n), exact: true }) });
const csv = (rows: string[]) => Buffer.from(rows.join("\n"));
async function checkFile(page: Page, address: string, label: string, body: Buffer) {
  await page.goto(address);
  await page.getByLabel(label).setInputFiles({ name: "upload.csv", mimeType: "text/csv", buffer: body });
  await page.getByRole("button", { name: "Check the file" }).click();
  await expect(page.getByRole("region", { name: "Rows in the file" })).toBeVisible();
}
const madeObjective = () => sql<{ code: string; source: string; subject_code: string }[]>`
  select code, source, subject_code from learning_objective where tenant_id = ${tenant} and title = ${TITLE}`;

test.beforeAll(async () => {
  [{ id: tenant }] = await sql<{ id: string }[]>`select id from tenant limit 1`;
  await aPerson(sql, COORD);
  await aPerson(sql, EDUCATOR);
  await sql`insert into activity (tenant_id, code, band, strand, name, steps) values (${tenant}, ${OLD.code}, 'G2', 'Reading', ${OLD.name}, 'Old steps')
            on conflict do nothing`;
});
test.afterAll(async () => {
  // this run's own rows only: the activities it added or set up, then the objective
  await sql`delete from activity where tenant_id = ${tenant} and (code = ${OLD.code} or name = ${NEW_ACT})`;
  await sql`delete from learning_objective where tenant_id = ${tenant} and title = ${TITLE}`;
  await sql.end();
});

test("1. the Upload tab opens the objectives upload, and each template has its columns in order", async ({ browser }) => {
  const page = await as(browser, COORD.email);
  await page.goto("/setup/curriculum");
  await page.getByRole("navigation", { name: "Curriculum" }).getByRole("link", { name: "Upload" }).click();
  await expect(page).toHaveURL(/\/setup\/curriculum\/upload$/);
  await expect(page.getByRole("heading", { level: 1, name: "Upload objectives" })).toBeVisible();
  const objectives = await page.request.get((await page.getByRole("link", { name: /Download template/ }).getAttribute("href"))!);
  expect((await objectives.text()).split(/\r?\n/)[0]).toBe("grade,subject,unit,title,code,signal");
  await page.getByRole("navigation", { name: "What to upload" }).getByRole("link", { name: "Activities" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Upload activities" })).toBeVisible();
  const activities = await page.request.get((await page.getByRole("link", { name: /Download template/ }).getAttribute("href"))!);
  expect((await activities.text()).split(/\r?\n/)[0]).toBe("grade,subject,strand,name,code,objectives,steps,materials,level_0,level_1,level_2,level_3");
  await page.context().close();
});

test("@core 2. an objectives file is checked row by row, then saving adds the objective as a person's", async ({ browser }) => {
  const page = await as(browser, COORD.email);
  const file = csv(["grade,subject,unit,title,code,signal", `G2,English,Poems to enjoy,${TITLE},,`, `G42,English,Poems,Nothing ${RUN},,`, `G2,English,,No unit ${RUN},,`]);
  await checkFile(page, "/setup/curriculum/upload", "Objectives file (.csv)", file);
  await expect(line(page, 2)).toContainText("Ready");
  await expect(line(page, 2)).toContainText("Adds LO-G2-U");
  await expect(line(page, 3)).toContainText("G42 is not a grade of the school");
  await expect(line(page, 4)).toContainText("Fill in unit");
  expect(await madeObjective()).toEqual([]);

  await page.getByRole("button", { name: "Save 1 row" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved: 1 objective saved." })).toBeVisible();
  const [made] = await madeObjective();
  expect(made).toMatchObject({ source: "person", subject_code: "ENG" });
  expect(made.code).toMatch(/^LO-G2-U\d{3}$/);
  await page.context().close();
});

test("3. an activities file adds an activity tied to the objective and fills only what is empty", async ({ browser }) => {
  const page = await as(browser, COORD.email);
  const [lo] = await madeObjective();
  const head = "grade,subject,strand,name,code,objectives,steps,materials,level_0,level_1,level_2,level_3";
  const file = csv([head, `G2,ENG,Reading,${NEW_ACT},,${lo.code},,,Finds no rhyme,,,`, `G2,ENG,Reading,${OLD.name},${OLD.code},,New steps,Poem card,,,,`]);
  await checkFile(page, "/setup/curriculum/upload/activities", "Activities file (.csv)", file);
  await expect(line(page, 2)).toContainText("tied to 1 objective");
  await expect(line(page, 3)).toContainText("steps left as it is, materials filled");
  await page.getByRole("button", { name: "Save 2 rows" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved: 2 activities saved." })).toBeVisible();
  const ties = await sql<{ lo_code: string }[]>`
    select ao.lo_code from activity_objective ao join activity a on a.tenant_id = ao.tenant_id and a.code = ao.activity_code
    where a.tenant_id = ${tenant} and a.name = ${NEW_ACT}`;
  expect(ties.map((t) => t.lo_code)).toEqual([lo.code]);
  const [old] = await sql<{ steps: string; materials: string }[]>`select steps, materials from activity where tenant_id = ${tenant} and code = ${OLD.code}`;
  expect(old).toEqual({ steps: "Old steps", materials: "Poem card" });
  await page.context().close();
});

test("4. an educator is refused at the upload", async ({ browser }) => {
  const page = await as(browser, EDUCATOR.email);
  await page.goto("/setup/curriculum/upload");
  // refused either way: by the page's right, or by the engine (only a coordinator uploads curriculum)
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("Upload objectives");
  await expect(page.getByLabel("Objectives file (.csv)")).toHaveCount(0);
  await page.context().close();
});
