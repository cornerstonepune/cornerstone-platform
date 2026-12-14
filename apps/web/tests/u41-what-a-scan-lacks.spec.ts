/**
 * U41 — what a scan lacks is said under Read a scan (goals/l11-a-scan-is-read-whole.yaml). Nimish, 2026-10-16: "a new
 * sheet has been uploaded … the system needs to evaluate and score them". That morning's Grade 3 scan held roll 4's
 * first page twice and roll 1's not at all, and nothing on the site said so.
 *
 * The run is written as the engine writes one (`inbox.read`: each copy's line on `flow_run.result`, by the child's id,
 * never a name), for a class of the test's own. Another class's educator does not see it.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClass, aPerson, forgetPerson } from "./rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const CLASS = "U41-G3";
const OTHER = "U41-G3B";
const FILE = "U41 scan.pdf";
const EDUCATOR = { email: "u41-educator@cornerstone.test", name: "U41 Educator", role: "educator", classes: [OTHER] };
const PASSWORD = "u41-a-long-test-password";
let run = "";

test.beforeAll(async () => {
  const kids = await aClass(sql, CLASS, "G3", ["Ana", "Bo"]);
  await aClass(sql, OTHER, "G3", ["Cy", "Di"]);
  await aPerson(sql, { ...EDUCATOR, password: PASSWORD });
  const copies = [
    { copy: 1, pages: [2], code: "CS41A001", child_id: kids.Ana, answers: 9, missing: [1], twice: [],
      lacks: ["page 1 of 2 is not in this file: scan it and send it to be read"], notes: [] },
    { copy: 2, pages: [3, 4, 9], code: "CS41A002", child_id: kids.Bo, answers: 21, missing: [],
      twice: [{ page: 1, file_pages: [3, 9] }], lacks: ["page 1 is in the file twice (pages 3 and 9): page 9 is read"], notes: [] },
    { copy: 3, pages: [11], code: "?", child_id: null, answers: 0, skipped: true, why: "no code could be read on the page" },
    // a child's paper found by its code, its photos not told apart (ADR 0226): three photos of a paper of four pages
    { copy: 4, pages: [5, 6, 7], code: "CS41A003", child_id: kids.Ana, answers: 0, by_code: true, skipped: true, unplaced: true, of: 4,
      why: "which pages of CS41A003 these are could not be told apart" },
  ];
  const [t] = await sql<{ id: string }[]>`select id from tenant limit 1`;
  [{ id: run }] = await sql<{ id: string }[]>`
    insert into flow_run (tenant_id, flow, trigger, status, finished_at, result)
    values (${t.id}, 'read-scan', ${`u41@cornerstone.test: ${FILE}`}, 'ok', now(), ${sql.json({ copies })}) returning id`;
});
test.afterAll(async () => {
  await sql`delete from flow_run where id = ${run}::uuid`;
  await forgetPerson(sql, EDUCATOR.email);
  await sql.end();
});

const lacks = (page: Page) =>
  page.getByRole("region", { name: "Read a scan" }).getByRole("list", { name: `What ${FILE} lacks` }).getByRole("listitem");

test("a scan's missing and doubled pages are said under Read a scan, by roll number", async ({ page }) => {
  // in a teacher's words (ADR 0226), each said once: the page with no code has its own picture and line above
  const said = [
    new RegExp(`^${CLASS} · roll 1: page 1 is missing from this scan, so it is not marked yet\\.\\s*Upload the missing page$`),
    `${CLASS} · roll 2: page 1 was scanned twice. The later scan was used; nothing to do.`,
  ];
  for (const at of ["/children/assessments?view=reading"]) {
    await page.goto(at);
    await expect(lacks(page), `on ${at}`).toHaveText(said);
    const panel = page.getByRole("region", { name: "Read a scan" });
    await expect(panel).toContainText(FILE);
    const row = panel.getByRole("table", { name: "Scans read last" }).getByRole("row").filter({ hasText: FILE }).first();
    await expect(row.locator('td[data-label="Copies read"]')).toHaveText("2");
    await expect(row.locator('td[data-label="Answers"]')).toHaveText("30");
    await expect(panel, "a roll number, never a name").not.toContainText(/Ana|Bo\b/);
    await expect(panel, "no engine words").not.toContainText(/could not be told apart|not read —|Copy 3/);
    await expect(lacks(page).first().getByRole("link", { name: "Upload the missing page" })).toHaveAttribute("href", "/children/assessments/upload");
    const waiting = panel.getByRole("list", { name: `Pages of ${FILE} waiting for their child` }).getByRole("listitem");
    await expect(waiting).toContainText("Page 11: the printed code on this page could not be read, so it is not marked yet. Whose page is it? Tap the child.");
  }
});

test("a paper whose photos could not be put in order asks which page each is, and sends what the person picked", async ({ page }) => {
  await page.goto("/children/assessments?view=reading");
  const panel = page.getByRole("region", { name: "Read a scan" });
  const paper = panel.getByRole("list", { name: `Papers of ${FILE} waiting for their page order` }).getByRole("listitem");
  await expect(paper).toContainText(`${CLASS} · roll 1: this child\u2019s paper is here, but we could not tell which page is which, so it is not marked yet. Pick the page number for each photo (the paper has 4 pages).`);
  const form = paper.getByRole("form", { name: `Page order for ${CLASS} · roll 1` });
  // each photo shown, the order they were scanned in already picked, every page of the paper and "Not this paper" on offer
  await expect(form.getByRole("img")).toHaveCount(3);
  for (const [photo, at] of [[5, "1"], [6, "2"], [7, "3"]] as const) await expect(form.getByLabel(`Photo ${photo} is`)).toHaveValue(at);
  await expect(form.getByLabel("Photo 7 is").getByRole("option")).toHaveText(["Page 1", "Page 2", "Page 3", "Page 4", "Not this paper"]);
  await form.getByLabel("Photo 7 is").selectOption("4");
  await form.getByLabel("Photo 6 is").selectOption("0");
  await form.getByRole("button", { name: "Save and mark this paper" }).click();
  // the engine was asked (its word comes back): this run's file was never sent, so it says so, and nothing is kept
  await expect(page).toHaveURL(/read=refused/);
  await expect(page.getByRole("status").filter({ hasText: "is no longer kept" })).toBeVisible();
  const [{ said }] = await sql<{ said: unknown }[]>`select result -> 'ordered' as said from flow_run where id = ${run}::uuid`;
  expect(said).toBeNull();
});

test("another class's educator does not see a scan of a class not theirs", async ({ browser }) => {
  const page = await (await browser.newContext({ storageState: { cookies: [], origins: [] } })).newPage();
  await page.goto("/login");
  await page.getByLabel("School email").fill(EDUCATOR.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).toHaveURL(/\/my-day$/);
  // the files read lately are the Assessments board's Reading view (the Upload papers page is retired, page charter B6)
  await page.goto("/children/assessments?view=reading");
  await expect(page.getByRole("heading", { name: "How the reader is doing" })).toBeVisible();
  await expect(page.locator("main")).not.toContainText(FILE);
});
