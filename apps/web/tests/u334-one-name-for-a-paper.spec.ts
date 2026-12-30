/**
 * U334 — one name for a paper (ADR 0333). A paper drawn for one child is named by what it tests, never "Home assessment", and by the same words
 * on the child's page and on its own; a name an educator gives it takes over on both. Its kind is said beside the name.
 */
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { rollsSaid } from "../app/(app)/children/assessments/[key]/made-line";
import { aClass } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "U334-CLASS";
const QR = `CS${randomBytes(3).toString("hex").toUpperCase()}`;
const BUILT = "Counting on + Number bonds + 1 more";
const GIVEN = "Number bonds, second look";
let child = "";
let tenant = "";

test.beforeAll(async () => {
  const kids = await aClass(sql, SECTION, "G2", ["Asha"]);
  child = kids.Asha;
  [{ tenant }] = await sql<{ tenant: string }[]>`select tenant_id as tenant from child_now where id = ${child}`;
  const [t] = await sql<{ id: string }[]>`
    insert into sheet_template (tenant_id, child_id, week, band, source) values (${tenant}, ${child}, to_date('2025-W20', 'IYYY-"W"IW'), 'G2', 'focus') returning id`;
  await sql`
    insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, week, section, kind, print_status, approved_by, approved_at, printed_at, key)
    values (${tenant}, ${QR}, ${t.id}, ${child}, to_date('2025-W20', 'IYYY-"W"IW'), ${SECTION}, 'evaluation', 'printed', 'u334', now(), now(),
            ${sql.json({ areas: [{ name: "Counting on" }, { name: "Number bonds" }, { name: "Doubles" }] })})`;
});
test.afterAll(async () => {
  await sql`update sheet_instance set print_status = 'void' where qr_code = ${QR}`;
  await sql.end();
});

const named = async (page: Page, name: string) => {
  await page.goto(`/worksheets/${QR}`);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await page.goto(`/growth/${child}?tab=papers`);
  await expect(page.locator("main").getByText(name).first()).toBeVisible();
};

test("a paper drawn for a child is named by what it tests, the same on the child's page and its own", async ({ page }) => {
  await named(page, BUILT);
  await expect(page.locator("main").getByText("Home assessment")).toHaveCount(0);
});

test("the name an educator gives it takes over on both, and an emptied name gives the built one back", async ({ page }) => {
  const [{ row }] = await sql<{ row: string }[]>`
    select concat_ws('~', kind, section, '2025-W20', 'areas:' || (key -> 'areas')::text) as row from sheet_instance where qr_code = ${QR}`;
  const name = (n: string) => sql`insert into change_log (tenant_id, table_name, row_id, op, after, origin) values (${tenant}, 'assessment', ${row}, 'name', ${sql.json({ name: n })}, 'u334')`;
  await name(GIVEN);
  await named(page, GIVEN);
  await name("");
  await named(page, BUILT);
});

test("roll numbers in a row are said by their ends", () => {
  const rolls = (...n: number[]) => n.map((x) => ({ roll_no: String(x), qr: `CS${x}` }));
  expect(rollsSaid(rolls(2, 5, 6, 7, 8, 11, 12))).toBe("roll 2, rolls 5 to 8, roll 11, roll 12");
  expect(rollsSaid([{ roll_no: null, qr: "CSX" }])).toBe("CSX");
});
