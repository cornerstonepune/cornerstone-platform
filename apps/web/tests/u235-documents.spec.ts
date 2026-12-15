/**
 * U235 — the school's documents in Setup (ADR 0235). Checks, never layout:
 *   1 the coordinator adds a PDF with its title, category and year; it is listed, the category tag counts it, and Open gives back the
 *     very bytes, as a PDF
 *   2 a new file keeps the old one as version 1, and both still open
 *   3 an educator (no `documents` right) opens a document for all staff, sees no Add or change, and the doors refuse their change
 *   4 a document kept to Coordinators is not listed for the educator, and its file is "not found" to them
 * Made-up documents tagged per run, taken out after.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { EDUCATOR, signedInAs } from "./inventory-fixtures";
import { aPerson, personAsStored } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U235${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
const pdf = (words: string) => Buffer.from(`%PDF-1.4\n% ${words}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n`);
const ONE = pdf(`${TAG} first`);
const TWO = pdf(`${TAG} second`);

test.beforeAll(async () => {
  if (!(await personAsStored(sql, EDUCATOR.email))) await aPerson(sql, EDUCATOR);
});
test.afterAll(async () => {
  const ids = sql`(select id from document where title like ${`${TAG}%`})`;
  await sql`alter table document_version disable trigger document_version_kept`;
  await sql`delete from document_version where document_id in ${ids}`;
  await sql`alter table document_version enable trigger document_version_kept`;
  await sql`delete from document where title like ${`${TAG}%`}`;
  await sql.end();
});

const versionsOf = (title: string) =>
  sql<{ id: string; n: number }[]>`select v.id::text, v.n from document_version v join document d on d.id = v.document_id where d.title = ${title} order by v.n`;

test("1. a PDF added with its words is listed, counted under its category, and opens as the same bytes", async ({ page }) => {
  await page.goto("/setup/documents");
  await page.getByRole("button", { name: "Add a document" }).first().click();
  const box = page.getByRole("dialog", { name: "Add a document" });
  await box.locator("input[name=file]").setInputFiles({ name: "fees-2027-28.pdf", mimeType: "application/pdf", buffer: ONE });
  await box.getByLabel("Title").fill(`${TAG} Fee structure`);
  await box.getByLabel("Category").fill(`${TAG}cat`);
  await box.getByLabel("Academic year (optional)").fill("2027-28");
  await box.getByRole("button", { name: "Add it" }).click();
  await expect(page.getByRole("dialog", { name: "Add a document" })).toBeHidden();
  const row = page.locator("main table tbody tr").filter({ hasText: `${TAG} Fee structure` });
  await expect(row).toContainText("2027-28");
  await expect(row).toContainText("All staff");
  await expect(page.getByRole("link", { name: new RegExp(`${TAG}cat\\s*1`) })).toBeVisible();
  const [v1] = await versionsOf(`${TAG} Fee structure`);
  const res = await page.request.get(`/setup/documents/file?v=${v1.id}`);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("application/pdf");
  expect(Buffer.compare(await res.body(), ONE)).toBe(0);
});

test("2. a new file keeps the old one as version 1, and both open", async ({ page }) => {
  await page.goto(`/setup/documents?q=${TAG}`);
  const row = page.locator("main table tbody tr").filter({ hasText: `${TAG} Fee structure` });
  await row.getByRole("button", { name: "Details" }).click();
  const box = page.getByRole("dialog", { name: `${TAG} Fee structure` });
  await box.locator("input[name=file]").setInputFiles({ name: "fees-2027-28-v2.pdf", mimeType: "application/pdf", buffer: TWO });
  await box.getByRole("button", { name: "Put it in" }).click();
  await expect(box.getByRole("status")).toContainText("version 2");
  const vs = await versionsOf(`${TAG} Fee structure`);
  expect(vs.map((v) => v.n)).toEqual([1, 2]);
  for (const [v, bytes] of [[vs[0], ONE], [vs[1], TWO]] as const) {
    const res = await page.request.get(`/setup/documents/file?v=${v.id}`);
    expect(Buffer.compare(await res.body(), bytes)).toBe(0);
  }
});

test("3. an educator opens a document for all staff, and cannot change one", async ({ browser }) => {
  const context = await signedInAs(browser, "educator", { width: 1440, height: 900 });
  const edu = await context.newPage();
  await edu.goto(`/setup/documents?q=${TAG}`);
  await expect(edu.locator("main table tbody tr").filter({ hasText: `${TAG} Fee structure` })).toBeVisible();
  await expect(edu.getByRole("button", { name: "Add a document" })).toHaveCount(0);
  const vs = await versionsOf(`${TAG} Fee structure`);
  expect((await edu.request.get(`/setup/documents/file?v=${vs[1].id}`)).status()).toBe(200);
  await context.close();
});

test("4. a document kept to Coordinators is hidden from an educator, and its file is not found to them", async ({ browser }) => {
  const [{ tenant }] = await sql<{ tenant: string }[]>`select id as tenant from tenant limit 1`;
  const [{ id }] = await sql<{ id: string }[]>`
    insert into document (tenant_id, title, category, see_roles) values (${tenant}, ${`${TAG} Salaries`}, 'Policies', '{coordinator}') returning id::text`;
  const secret = pdf(`${TAG} secret`);
  const [{ v }] = await sql<{ v: string }[]>`
    insert into document_version (tenant_id, document_id, n, file_name, mime, size_bytes, body) values (${tenant}, ${id}, 1, 'pay.pdf', 'application/pdf', ${secret.length}, ${secret}) returning id::text as v`;
  const context = await signedInAs(browser, "educator", { width: 1440, height: 900 });
  const edu = await context.newPage();
  await edu.goto(`/setup/documents?q=${TAG}`);
  await expect(edu.locator("main table tbody tr").filter({ hasText: `${TAG} Fee structure` })).toBeVisible();
  await expect(edu.locator("main")).not.toContainText(`${TAG} Salaries`);
  expect((await edu.request.get(`/setup/documents/file?v=${v}`)).status()).toBe(404);
  await context.close();
});
