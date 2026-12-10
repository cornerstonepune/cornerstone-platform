/**
 * U184 — SO-upload-papers, /children/assessments/upload (ADR 0184). Nimish, 8 Dec 2026: "The educator can upload any
 * file. The system should be reading the QR code … and then automatically attaching it to the relevant assessment."
 * Checks, never layout:
 *   1 (in the core) the page opens from the rail; a file's run says where each paper went (class, how it was placed) and the
 *     page no code was read on waits under Needs you; "Not a paper page" sets it aside, and it no longer waits
 *   2 a code the school never printed is refused in the engine's words, and the page keeps waiting
 *   3 two files dropped at once: the first is read, the same bytes under another name are refused ("already read");
 *     a waiting page placed by picking the child's copy is given that copy's code and read again
 * Children are named by class and Sr. No. only. The reading of boxes needs Amazon's reader, which a test machine has
 * not got, so in 3 what the sorting came to is written onto the run as the engine writes it (as u48 does).
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { ENGINE_PORT } from "../playwright.config";
import { aClass } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const TAG = Math.random().toString(36).slice(2, 6).toUpperCase();
const CLASS = `U184-${TAG}`;
const WORKSHEET = "R22-H03";
const HERE = "/children/assessments/upload";
const dir = path.join(__dirname, "..", "test-results", "u184");
let kids: Record<string, string> = {};
const codes: Record<string, string> = {};
let scan = "";
let pages = 0;
const FILE = `U184 ${TAG} scan.pdf`;
const DUP = `U184 ${TAG} IMG_0001.pdf`;

/** A file's run as the engine writes one, put in by the signed-in educator. */
async function aRun(file: string, copies: object[], n: number): Promise<string> {
  const [t] = await sql<{ id: string }[]>`select id from tenant limit 1`;
  const [{ id }] = await sql<{ id: string }[]>`
    insert into flow_run (tenant_id, flow, trigger, status, finished_at, result, uploaded_by)
    values (${t.id}, 'read-scan', ${`e2e@cornerstone.test: ${file}`}, 'ok', now(), ${sql.json({ pages: n, file, copies } as never)},
            (select id from staff where id = (select public.staff_of_email('e2e@cornerstone.test'))))
    returning id`;
  return id;
}

const waitingPage = (n: number) => ({ copy: 2, pages: [n], code: "?", child_id: null, answers: 0, skipped: true, why: "no code could be read on the page", no_code: [n] });

test.beforeAll(async () => {
  kids = await aClass(sql, CLASS, "G3", ["Ana", "Bo"]);
  const res = await fetch(`http://127.0.0.1:${ENGINE_PORT}/worksheet/${WORKSHEET}/for.pdf`, {
    method: "POST",
    headers: { "X-Engine-Key": process.env.E2E_ENGINE_KEY!, "content-type": "application/json" },
    body: JSON.stringify({ children: [kids.Ana, kids.Bo], week: "2026-W49", by: "e2e@cornerstone.test" }),
  });
  expect(res.status, await res.clone().text()).toBe(200);
  for (const r of await sql<{ child_id: string; qr_code: string }[]>`
      select child_id, qr_code from sheet_instance where child_id = any(${[kids.Ana, kids.Bo]}::uuid[])`)
    codes[r.child_id] = r.qr_code;
  mkdirSync(dir, { recursive: true });
  const printed = path.join(dir, `printed-${TAG}.pdf`);
  writeFileSync(printed, Buffer.from(await res.arrayBuffer()));
  // the printed copies as a scanner gives them, the first page's code covered: its corner, and the code in words
  scan = path.join(dir, FILE);
  const python = path.resolve(__dirname, "../../../packages/engine/.venv/bin/python");
  pages = Number(
    execFileSync(python, [
      "-c",
      [
        "import sys, pymupdf",
        "d = pymupdf.open(sys.argv[1]); p = d[0]; r = p.rect",
        "p.draw_rect(pymupdf.Rect(r.width * 0.5, 0, r.width, r.height * 0.22), color=(1, 1, 1), fill=(1, 1, 1))",
        "[p.draw_rect(h + (-4, -4, 80, 4), color=(1, 1, 1), fill=(1, 1, 1)) for h in p.search_for('CS')]",
        "d.save(sys.argv[2]); print(len(d))",
      ].join("\n"),
      printed,
      scan,
    ]).toString(),
  );
  copyFileSync(scan, path.join(dir, DUP));
});
test.afterAll(async () => {
  await sql`delete from flow_run where flow = 'read-scan' and trigger like ${`%U184 ${TAG}%`}`;
  await sql.end();
});

const needsYou = (page: Page) => page.getByRole("region", { name: "Needs you" });
const went = (page: Page) => page.getByRole("region", { name: "Where each page went" });
// one list a view (P6): the pages that need you, or where every page went, a tag each; a row's Place opens that one page's form
const show = async (page: Page, tag: "Needs you" | "Where each page went") => page.getByRole("group", { name: "Show" }).getByRole("link", { name: new RegExp(`^${tag}`) }).click();
const placing = async (page: Page, file: string, n: number) => {
  await needsYou(page).getByRole("row").filter({ hasText: file }).filter({ has: page.getByRole("cell", { name: String(n), exact: true }) }).getByRole("link", { name: "Place page" }).click();
  return needsYou(page).getByRole("form", { name: `Place page ${n} of ${file}` });
};

test("@core Upload papers says where each paper went, and a page set aside no longer waits", async ({ page }) => {
  const file = `U184 ${TAG} seeded.pdf`;
  const copy = { copy: 1, pages: [1, 2], code: WORKSHEET, child_id: kids.Ana, answers: 0, by_code: true, no_code: [], given: [], printed: [2], typed: [], missing: [], lacks: [] };
  const run = await aRun(file, [copy, waitingPage(3)], 3);

  await page.goto("/children/assessments");
  await page.getByRole("link", { name: "Upload papers" }).first().click();
  await expect(page).toHaveURL(new RegExp(`${HERE}$`));
  await expect(page.getByRole("heading", { level: 1, name: "Upload papers" })).toBeVisible();
  await expect(page.getByLabel("Choose scans")).toBeAttached();

  await show(page, "Where each page went");
  const row = went(page).getByRole("row").filter({ hasText: file });
  await expect(row).toContainText(CLASS);
  await expect(row).toContainText("printed code 1");
  await expect(went(page), "a class and Sr. No., never a name").not.toContainText(/Ana|Bo\b/);

  await show(page, "Needs you");
  const waiting = needsYou(page).getByRole("row").filter({ hasText: file });
  await expect(waiting).toHaveCount(1);
  await (await placing(page, file, 3)).getByRole("button", { name: "Not a paper page" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Page 3 is set aside: it is not read." })).toBeVisible();
  const [{ given }] = await sql<{ given: { page: number; skip?: boolean; by: string }[] }[]>`
    select result -> 'given' as given from flow_run where id = ${run}`;
  expect(given.map((g) => [g.page, g.skip, g.by])).toEqual([[3, true, "e2e@cornerstone.test"]]);
  await expect(needsYou(page).getByRole("row").filter({ hasText: file })).toHaveCount(0);
  await show(page, "Where each page went");
  await expect(went(page).getByRole("row").filter({ hasText: file }).filter({ hasText: "Set aside" })).toHaveCount(1);
});

test("a code the school never printed is refused in words, and the page keeps waiting", async ({ page }) => {
  const file = `U184 ${TAG} typo.pdf`;
  await aRun(file, [waitingPage(1)], 1);
  await page.goto(HERE);
  const form = await placing(page, file, 1);
  await form.getByLabel("Code printed on page 1").fill("CS000123");
  await form.getByRole("button", { name: "Use this code" }).click();
  await expect(page.getByRole("status").filter({ hasText: "CS000123 is not a code the school printed" })).toBeVisible();
  await expect(needsYou(page).getByRole("row").filter({ hasText: file })).toHaveCount(1);
});

test("files dropped together: the same file is read once, and a waiting page is placed by picking the child's copy", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto(HERE);
  await page.getByLabel("Choose scans").setInputFiles([scan, path.join(dir, DUP)]);
  const sent = page.getByRole("list", { name: "Scans sent" });
  await expect(sent.getByRole("listitem").filter({ hasText: FILE })).toContainText(`${pages} pages found`, { timeout: 60_000 });
  await expect(sent.getByRole("listitem").filter({ hasText: DUP })).toContainText(`already read on`, { timeout: 60_000 });
  await expect(sent.getByRole("listitem").filter({ hasText: DUP })).toContainText("nothing is read twice");

  const [f] = await sql<{ id: string }[]>`select id from flow_run where flow = 'read-scan' and trigger like ${`%${FILE}`}`;
  await expect
    .poll(async () => (await sql<{ status: string }[]>`select status from flow_run where id = ${f.id}`)[0].status, { timeout: 120_000, intervals: [3_000] })
    .not.toBe("running");
  // what the sorting came to, as the engine writes it: Ana's copy without its first page, which is nobody's
  const half = pages / 2;
  const span = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);
  const copies = [
    { ...waitingPage(1), copy: 1 },
    { copy: 2, pages: span(2, half - 1), code: WORKSHEET, child_id: kids.Ana, answers: 0, by_code: true, no_code: [], given: [], printed: [], typed: [], missing: [1], lacks: [] },
    { copy: 3, pages: span(half + 1, half), code: WORKSHEET, child_id: kids.Bo, answers: 0, by_code: true, no_code: [], given: [], printed: [], typed: [], missing: [], lacks: [] },
  ];
  await sql`update flow_run set status = 'ok', error = null, result = result || ${sql.json({ copies } as never)} where id = ${f.id}`;
  await page.reload();

  const form = await placing(page, FILE, 1);
  await form.getByLabel("Assessment and child").selectOption({ label: `${CLASS} · Sr. No. 1` });
  await form.getByRole("button", { name: "Place it" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Page 1 is being read now" })).toBeVisible();
  const [{ given }] = await sql<{ given: { page: number; code?: string; by: string }[] }[]>`
    select result -> 'given' as given from flow_run where id = ${f.id}`;
  expect(given.map((g) => [g.page, g.code, g.by])).toEqual([[1, codes[kids.Ana], "e2e@cornerstone.test"]]);
});
