/**
 * U201 (#1360) — the maths signer's page, /setup/curriculum/sign-off: opens for the curriculum right and refuses without it; shows the numbers
 * and the Cambridge words (placeholders here); Fine and Not quite answer a row; Sign makes the grade's links and checked question tags the
 * signer's; anyone but the named signer sees no way to sign. The rows are the spec's own, in a grade band of its own (G9) put in the
 * school's scope for the run and put back after. Checks what a person is shown or refused, never layout.
 */
import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { SIGNED_IN } from "../playwright.config";
import { aPerson } from "./rows";
import { sessionFor } from "./inventory-fixtures";
import { TEST_STAFF } from "./global-setup";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const FW = "U1360-FW";
const LO = (n: number) => `LO-U1360-${n}`;
const ST = (n: number) => `U1360-S${n}`;
const KEYS = ["curriculum.scope", "stmt.band_level", "stmt.scope", "curriculum.signer.NUM"];
const EDUCATOR = { email: "u1360-educator@cornerstone.test", name: "Sign-off Educator", role: "educator", classes: [], subjects: [] };
const OFFICE = { email: "u1360-office@cornerstone.test", name: "Sign-off Office", role: "office", classes: [], subjects: [] };
let tenant = "";
let saved: { key: string; value: unknown }[] = [];

const put = (key: string, value: unknown) =>
  sql`insert into config (tenant_id, key, value, description) values (${tenant}, ${key}, ${sql.json(value as never)}, 'u1360') on conflict (tenant_id, key) do update set value = excluded.value`;
const links = () => sql<{ lo: string; st: string; source: string }[]>`select lo_code as lo, statement_code as st, source from objective_statement where framework_code = ${FW} order by 1, 2`;

test.beforeAll(async () => {
  [{ id: tenant }] = await sql<{ id: string }[]>`select tenant_id as id from subject where code = 'NUM' limit 1`;
  saved = await sql<{ key: string; value: unknown }[]>`select key, value from config where key = any(${KEYS})`;
  const [me] = await sql<{ staff_id: string }[]>`select staff_id from pii.staff where email = ${TEST_STAFF.email}`;
  await put("curriculum.scope", { subject: "NUM", grades: ["G9"] });
  await put("stmt.band_level", { G9: ["Stage 2", "Stage 3"] });
  await put("stmt.scope", { [FW]: { kinds: ["learning_objective"], levels: ["Stage 2", "Stage 3"], subject: "NUM" } });
  await put("curriculum.signer.NUM", me.staff_id);
  await sql`insert into framework (tenant_id, code, name, publisher, kind) values (${tenant}, ${FW}, 'U1360 placeholder framework', 'Placeholder', 'international') on conflict do nothing`;
  for (let n = 1; n <= 5; n++)
    await sql`insert into learning_objective (tenant_id, code, band, subject, unit, title, signal, source, subject_code)
      values (${tenant}, ${LO(n)}, 'G9', 'Numeracy', 'U1360 unit', ${`U1360 objective ${n}`}, 'Foundational', 'school', 'NUM') on conflict (tenant_id, code) do update set retired = false`;
  // S1: extends a later stage (odd). S2: one objective, partly (odd). S3: two objectives, partly (fine). S4: no objective holds it.
  for (const [n, level] of [[1, "Stage 3"], [2, "Stage 2"], [3, "Stage 2"], [4, "Stage 2"]] as const)
    await sql`insert into framework_statement (tenant_id, framework_code, code, printed_code, kind, level_code, text, ord)
      values (${tenant}, ${FW}, ${ST(n)}, ${`9X.0${n}`}, 'learning_objective', ${level}, ${`placeholder words ${n}`}, ${n}) on conflict do nothing`;
  await sql`delete from objective_statement where framework_code = ${FW}`;
  for (const [lo, st, rel] of [[1, 1, "extends"], [2, 2, "partly_meets"], [3, 3, "partly_meets"], [4, 3, "partly_meets"]] as const)
    await sql`insert into objective_statement (tenant_id, lo_code, framework_code, statement_code, relation, source) values (${tenant}, ${LO(lo)}, ${FW}, ${ST(st)}, ${rel}, 'machine')`;
  await sql`delete from question_objective where skill_set_code like 'U1360-%'`;
  await sql`insert into question_objective (tenant_id, skill_set_code, template, lo_code, status, made_by, checked_by, reason) values
    (${tenant}, 'U1360-ADD', 'sum', ${LO(3)}, 'checked', 'code:shortlist', 'skill.checker', 'the only objective'),
    (${tenant}, 'U1360-SUB', 'sum', ${LO(4)}, 'sent_back', 'code:shortlist', 'skill.checker', 'the checker disagreed'),
    (${tenant}, 'U1360-DRAFT', 'sum', ${LO(4)}, 'draft', 'code:shortlist', null, '')`;
  await sql`delete from config where tenant_id = ${tenant} and key like 'curriculum.no_statement.LO-U1360-%'`;
  for (const p of [EDUCATOR, OFFICE]) await aPerson(sql, p);
});

test.afterAll(async () => {
  await sql`delete from question_objective where skill_set_code like 'U1360-%'`;
  await sql`delete from objective_statement where framework_code = ${FW}`;
  await sql`delete from config where tenant_id = ${tenant} and key like 'curriculum.no_statement.LO-U1360-%'`;
  for (const key of KEYS) await sql`delete from config where tenant_id = ${tenant} and key = ${key}`;
  for (const s of saved) await put(s.key, s.value);
  await sql.end();
});

const stat = (page: import("@playwright/test").Page, id: string) => page.locator(`[data-stat="${id}"] .b-stat-n`);

test("1. the page opens for the curriculum right: the numbers, the words and what needs the signer", async ({ page }) => {
  await page.goto("/setup/curriculum/sign-off?grade=G9");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("cover Cambridge");
  await expect(stat(page, "codes")).toHaveText("4");
  await expect(stat(page, "linked")).toHaveText("3");
  await expect(stat(page, "need")).toHaveText("4"); // two odd links, the code no objective holds, and the question kind sent back
  await expect(stat(page, "nocode")).toHaveText("1");
  await expect(page.locator('[data-odd="U1360-S1~LO-U1360-1"]')).toContainText("Extends");
  await expect(page.locator('[data-odd="U1360-S2~LO-U1360-2"]')).toContainText("One objective only");
  await expect(page.locator('[data-sent-back="U1360-SUB/sum"]')).toBeVisible();
  await page.locator('[data-odd="U1360-S1~LO-U1360-1"] [data-peek]').click(); // the whole words, in a window with a close button
  await expect(page.getByRole("dialog")).toContainText("placeholder words 1");
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("link", { name: /Looks fine/ }).click();
  await expect(page.locator('[data-fine="U1360-S3~LO-U1360-3"]')).toBeVisible();
  await expect(page.locator('[data-checked="U1360-ADD/sum"]')).toBeVisible();
});

test("2. a person without the curriculum right is refused", async ({ browser }) => {
  const c = await browser.newContext({ baseURL: "http://localhost:3100" });
  await c.addCookies([{ name: "cs_staff", value: sessionFor(OFFICE.email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  const page = await c.newPage();
  await page.goto("/setup/curriculum/sign-off?grade=G9");
  await expect(page.getByRole("heading", { name: "Not yours to open" })).toBeVisible();
  await expect(page.locator("[data-sign]")).toHaveCount(0);
  await c.close();
});

test("3. someone who is not the named signer reads the page and cannot answer or sign", async ({ browser }) => {
  const c = await browser.newContext({ baseURL: "http://localhost:3100" });
  await c.addCookies([{ name: "cs_staff", value: sessionFor(EDUCATOR.email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  const page = await c.newPage();
  await page.goto("/setup/curriculum/sign-off?grade=G9");
  await expect(stat(page, "codes")).toHaveText("4");
  await expect(page.locator("[data-sign], [data-answer]")).toHaveCount(0);
  await expect(page.locator("[data-sign-bar]")).toContainText("Only the person the school named");
  await c.close();
  expect((await links()).every((l) => l.source === "machine")).toBe(true);
});

test("4. Fine makes a link the signer's; Not quite on the looks-fine list takes only that link away", async ({ page }) => {
  await page.goto("/setup/curriculum/sign-off?grade=G9");
  await page.locator('[data-answer="fine:LO-U1360-1:U1360-S1"]').click();
  await expect(page.locator("[data-said]")).toHaveText("Saved.");
  await expect(stat(page, "need")).toHaveText("3");
  await page.goto("/setup/curriculum/sign-off?grade=G9&tab=fine");
  await page.locator('[data-answer="wrong:LO-U1360-4:U1360-S3"]').click();
  await expect(page.locator("[data-said]")).toHaveText("Saved.");
  expect((await links()).map((l) => `${l.lo}~${l.st}~${l.source}`)).toEqual(["LO-U1360-1~U1360-S1~person", "LO-U1360-2~U1360-S2~machine", "LO-U1360-3~U1360-S3~machine"]);
});

test("5. the school's own: an objective with no code says so and leaves the list", async ({ page }) => {
  await page.goto("/setup/curriculum/sign-off?grade=G9&tab=nocode");
  await expect(page.locator('[data-no-code="LO-U1360-5"]')).toBeVisible();
  await page.locator('[data-answer="school_own:LO-U1360-5"]').click();
  await expect(page.locator("[data-said]")).toHaveText("Saved.");
  await expect(page.locator('[data-no-code="LO-U1360-5"]')).toHaveCount(0);
  await expect(page.locator('[data-no-code="LO-U1360-4"]')).toBeVisible(); // its link was taken away in 4: it has no code now
});

test("6. the named signer signs: links and checked tags are theirs, the sent-back kind waits, and the bar says who and when", async ({ page }) => {
  if (process.env.SIGNOFF_SHOTS) {
    mkdirSync(process.env.SIGNOFF_SHOTS, { recursive: true });
    const shot = await page.context().browser()!.newContext({ baseURL: "http://localhost:3100", storageState: SIGNED_IN, deviceScaleFactor: 2, viewport: { width: 1280, height: 1000 } });
    const p = await shot.newPage();
    await p.goto("/setup/curriculum/sign-off?grade=G9");
    await p.screenshot({ path: `${process.env.SIGNOFF_SHOTS}/built-1.png`, fullPage: true });
    await p.goto("/setup/curriculum/sign-off?grade=G9&tab=fine");
    await p.screenshot({ path: `${process.env.SIGNOFF_SHOTS}/built-2.png`, fullPage: true });
    await shot.close();
  }
  await page.goto("/setup/curriculum/sign-off?grade=G9");
  await page.locator("[data-sign]").click();
  await expect(page.locator("[data-said]")).toContainText("Signed: 2 Cambridge links and 1 question tags.");
  const kinds = await sql<{ k: string; status: string; signed: boolean }[]>`select skill_set_code as k, status, signed_by is not null as signed from question_objective where skill_set_code like 'U1360-%' order by 1`;
  expect(kinds).toEqual([
    { k: "U1360-ADD", status: "live", signed: true },
    { k: "U1360-DRAFT", status: "draft", signed: false },
    { k: "U1360-SUB", status: "sent_back", signed: false },
  ]);
  expect((await links()).every((l) => l.source === "person")).toBe(true);
  await expect(page.locator("[data-signed]")).toContainText("Signed by End-to-end test");
  await expect(stat(page, "signed")).toHaveText("2");
});
