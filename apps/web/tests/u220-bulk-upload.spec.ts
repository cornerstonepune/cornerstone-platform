/**
 * U220 — SO-bulk-upload, /stock/upload and /setup/catalogue/upload (ADR 0220). Checks, never layout:
 *   1 each template downloads with its columns in order, the ones that must be filled first
 *   2 a keeper's count file is checked row by row (ready, or can't be saved with the engine's reason) and nothing is written
 *   3 saving writes one count for each ready row, the minimum with it, and nothing for the others
 *   4 a person who keeps no store is refused at the upload and its template
 *   5 a coordinator's catalogue file adds a new item and fills an empty field of an item already there, leaving a filled one as it is
 *   6 an educator sees no upload link on the Catalogue and is refused at the upload
 * Its own campus, keeper and items, new for each run (a stock move is never edited or deleted): fake names, placeholder emails, made-up items.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import postgres from "postgres";
import { FAKE_STAFF } from "./fake-names";
import { sessionFor } from "./inventory-fixtures";
import { aPerson } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const RUN = Date.now().toString(36);
const CAMPUS = `U220 Annexe ${RUN}`;
const KEEPER = { email: `u220-keeper-${RUN}@cornerstone.test`, name: FAKE_STAFF[1], role: "ops", classes: [], subjects: [] };
const COORD = { email: `u220-coordinator-${RUN}@cornerstone.test`, name: FAKE_STAFF[3], role: "coordinator", classes: [], subjects: [] };
const EDUCATOR = { email: `u220-educator-${RUN}@cornerstone.test`, name: FAKE_STAFF[2], role: "educator", classes: [], subjects: [] };
const STATIONERY = "Stationery & art supplies";
const ITEMS = {
  beads: { code: `MAT-U220-${RUN}-1`, name: `U220 Zircon beads ${RUN}`, unit: "packet" },
  string: { code: `MAT-U220-${RUN}-2`, name: `U220 Zircon string ${RUN}`, unit: "roll" },
  felt: { code: `MAT-U220-${RUN}-3`, name: `U220 Zircon felt ${RUN}`, unit: "sheet" },
};
const NEW_ITEM = `U220 Zircon clay ${RUN}`;
let tenant = "";
let campus = "";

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
const moves = (code: string) =>
  sql<{ kind: string; quantity: string }[]>`select kind, quantity::text from stock_move where campus_id = ${campus} and material_code = ${code} order by seq, kind`;

const COUNT_FILE = () =>
  csv([
    "item,quantity,campus,minimum,reason",
    `${ITEMS.beads.name},12,,,`,
    `${ITEMS.string.code.toLowerCase()},4,,2,`,
    `U220 No such thing ${RUN},3,,,`,
    `${ITEMS.felt.name},,,,`,
  ]);

test.beforeAll(async () => {
  [{ id: tenant }] = await sql<{ id: string }[]>`select id from tenant limit 1`;
  await sql`insert into campus (tenant_id, name) values (${tenant}, ${CAMPUS}) on conflict (tenant_id, name) do nothing`;
  [{ id: campus }] = await sql<{ id: string }[]>`select id from campus where tenant_id = ${tenant} and name = ${CAMPUS}`;
  const keeper = (await aPerson(sql, KEEPER)).id;
  await sql`update staff set campus_id = ${campus} where id = ${keeper}`;
  await aPerson(sql, COORD);
  await aPerson(sql, EDUCATOR);
  for (const i of Object.values(ITEMS)) await sql`insert into material_item (tenant_id, code, name, unit) values (${tenant}, ${i.code}, ${i.name}, ${i.unit}) on conflict do nothing`;
  // felt already has a price: the catalogue upload leaves it as it is and says so
  await sql`update material_item set unit_value = 30 where tenant_id = ${tenant} and code = ${ITEMS.felt.code}`;
});
test.afterAll(async () => {
  await sql.end();
});

test("1. each template downloads with its columns in order", async ({ browser }) => {
  const keeper = await as(browser, KEEPER.email);
  await keeper.goto("/stock/upload");
  await expect(keeper.getByRole("heading", { level: 1, name: "Upload a stock count" })).toBeVisible();
  const stock = await keeper.request.get((await keeper.getByRole("link", { name: /Download template/ }).getAttribute("href"))!);
  expect(stock.ok()).toBe(true);
  expect((await stock.text()).split(/\r?\n/)[0]).toBe("item,quantity,campus,minimum,reason");
  await keeper.context().close();

  const coord = await as(browser, COORD.email);
  await coord.goto("/setup/catalogue/upload");
  await expect(coord.getByRole("heading", { level: 1, name: "Upload catalogue items" })).toBeVisible();
  const items = await coord.request.get((await coord.getByRole("link", { name: /Download template/ }).getAttribute("href"))!);
  expect(items.ok()).toBe(true);
  expect((await items.text()).split(/\r?\n/)[0]).toBe("name,unit,code,category,kept_in,price");
  await coord.context().close();
});

test("2. a count file is checked row by row and nothing is saved yet", async ({ browser }) => {
  const page = await as(browser, KEEPER.email);
  await checkFile(page, "/stock/upload", "Stock count file (.csv)", COUNT_FILE());
  await expect(line(page, 2)).toContainText("Ready");
  await expect(line(page, 2)).toContainText(`Counts 12`);
  await expect(line(page, 3)).toContainText("Ready");
  await expect(line(page, 3)).toContainText("minimum 2");
  await expect(line(page, 4)).toContainText("Can't be saved");
  await expect(line(page, 4)).toContainText("No item called");
  await expect(line(page, 5)).toContainText("Can't be saved");
  await expect(line(page, 5)).toContainText("Fill in quantity");
  await expect(page.getByRole("button", { name: "Save 2 rows" })).toBeVisible();
  for (const i of Object.values(ITEMS)) expect(await moves(i.code)).toEqual([]);
  await page.context().close();
});

test("3. saving writes one count for each ready row and nothing for the others", async ({ browser }) => {
  const page = await as(browser, KEEPER.email);
  await checkFile(page, "/stock/upload", "Stock count file (.csv)", COUNT_FILE());
  await page.getByRole("button", { name: "Save 2 rows" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved: 2 items counted." })).toBeVisible();
  expect((await moves(ITEMS.beads.code)).map((m) => m.kind)).toEqual(["count"]);
  expect((await moves(ITEMS.string.code)).map((m) => m.kind).sort()).toEqual(["count", "minimum"]);
  expect(await moves(ITEMS.felt.code)).toEqual([]);
  await page.context().close();
});

test("4. a person who keeps no store is refused at the upload and its template", async ({ browser }) => {
  const page = await as(browser, EDUCATOR.email);
  await page.goto("/stock/upload");
  await expect(page.getByRole("heading", { level: 1, name: "Not for you" })).toBeVisible();
  await expect(page.getByLabel("Stock count file (.csv)")).toHaveCount(0);
  expect((await page.request.get("/stock/upload/template")).status()).toBe(403);
  await page.context().close();
});

test("5. a catalogue file adds a new item and fills only what is empty", async ({ browser }) => {
  const page = await as(browser, COORD.email);
  await page.goto("/setup/catalogue");
  await page.getByRole("link", { name: "Upload items (.csv)" }).click();
  await expect(page).toHaveURL(/\/setup\/catalogue\/upload$/);
  await checkFile(
    page,
    "/setup/catalogue/upload",
    "Catalogue file (.csv)",
    csv(["name,unit,code,category,kept_in,price", `${NEW_ITEM},packet,,${STATIONERY},class,₹45`, `${ITEMS.felt.name},sheet,,,school,40`, `U220 Nothing ${RUN},,,,,`]),
  );
  await expect(line(page, 2)).toContainText("Ready");
  await expect(line(page, 2)).toContainText("Adds");
  await expect(line(page, 3)).toContainText("Ready");
  await expect(line(page, 3)).toContainText("price left as ₹30");
  await expect(line(page, 4)).toContainText("Fill in unit");
  expect(await sql`select 1 from material_item where tenant_id = ${tenant} and name = ${NEW_ITEM}`).toHaveLength(0);

  await page.getByRole("button", { name: "Save 2 rows" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved: 2 items saved." })).toBeVisible();
  const [made] = await sql<{ unit: string; category: string | null; home: string | null; price: string | null }[]>`
    select unit, category, home, unit_value::text as price from material_item where tenant_id = ${tenant} and name = ${NEW_ITEM}`;
  expect(made).toMatchObject({ unit: "packet", category: STATIONERY, home: "class" });
  expect(Number(made.price)).toBe(45);
  const [felt] = await sql<{ home: string | null; price: string }[]>`
    select home, unit_value::text as price from material_item where tenant_id = ${tenant} and code = ${ITEMS.felt.code}`;
  expect(felt.home).toBe("school");
  expect(Number(felt.price)).toBe(30);
  await page.context().close();
});

test("6. an educator sees no upload link on the Catalogue and is refused at the upload", async ({ browser }) => {
  const page = await as(browser, EDUCATOR.email);
  await page.goto("/setup/catalogue");
  await expect(page.getByRole("link", { name: "Upload items (.csv)" })).toHaveCount(0);
  await page.goto("/setup/catalogue/upload");
  // An educator holds no setup right, so the page sends them to the refusal page, as every Setup page does.
  await expect(page).toHaveURL(/\/refused\?right=setup$/);
  await expect(page.getByLabel("Catalogue file (.csv)")).toHaveCount(0);
  expect((await page.request.get("/setup/catalogue/upload/template")).status()).toBe(403);
  await page.context().close();
});
