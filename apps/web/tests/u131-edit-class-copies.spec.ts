/**
 * U131 (ADR 0131 decisions 10 to 12, S21, S22 state 15): class practice and class assessment copies drawn for a child are edited as a home
 * assessment is, stay in their assessment, and are decided by their own kind. The engine's own rules are tests/test_edit_class_copy.py.
 */
import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { WEB_PORT } from "../playwright.config";
import { approve, edits, forgetPapers, now, papers, whereIs } from "./paper-edit-rows";
import { aPerson, forgetPerson } from "./rows";

test.use({ viewport: { width: 1280, height: 900 } });
test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "U131-CLASS";
const ELSEWHERE = { email: "u131-elsewhere@cornerstone.test", name: "U131 Elsewhere", role: "educator", classes: ["U131-NONE"] };
test.afterAll(async () => {
  await forgetPapers(sql, SECTION);
  await forgetPerson(sql, ELSEWHERE.email);
  await sql.end();
});
const edit = (page: Page) => page.getByRole("link", { name: "Edit this paper" });
const line = (page: Page) => page.locator("[data-made-line]");
const tick = (page: Page, n: number) => page.getByRole("checkbox", { name: `Remove question ${n}`, exact: true });

for (const [kind, words] of [["practice", "class practice"], ["assessment", "class assessment"], ["focus", "home assessment"]] as const) {
  test(`${words}: Edit on every copy waiting, the approve button names it, and an edited copy stays in it`, async ({ page }) => {
    await forgetPapers(sql, SECTION);
    const made = await papers(sql, SECTION, ["Alba", "Bea", "Cal"], { kind });
    const at = await whereIs(sql, made.Cal);
    await page.goto(at.list);
    await expect(edit(page)).toHaveCount(3);
    await expect(line(page)).toHaveText("3 copies wait for your approval and can be edited while they wait.");
    await approve(sql, made.Alba);
    await page.reload();
    await expect(edit(page), "an approved copy has no Edit").toHaveCount(2);
    await edit(page).last().click();
    await expect(page.getByRole("button", { name: `Approve this ${words}` })).toBeVisible();
    await expect(page.locator("#panel-h")).toBeFocused();
    // both 2-digit adds: a skill and level left with no question
    for (const n of [5, 6]) await tick(page, n).check();
    await page.locator("[data-remove-question]").click();
    await expect(page.locator("[data-land]").first()).toContainText("Removed 2 questions: the paper now holds 4.");
    const changed = (await now(sql, SECTION))["3"];
    expect((await whereIs(sql, changed.qr)).list, "the same assessment").toBe(at.list);
    await page.goto(at.list);
    await expect(edit(page)).toHaveCount(2);
    await expect(page.getByText("This page could not be found.")).toHaveCount(0);
    await approve(sql, made.Bea);
    await page.reload();
    await expect(line(page)).toHaveText("1 of 3 copies waits for approval after an edit; 2 are approved and with the children.");
    const notice = page.locator("[data-changed-line]");
    if (kind === "focus") await expect(notice, "a home assessment is as it was (S21 state 3)").toHaveCount(0);
    else {
      await expect(notice).toHaveText(`Cal's copy was changed: it stays in this ${words} and waits for your approval.`);
      await expect(page.getByRole("status").filter({ has: notice })).toHaveClass(/state-wait-bg/);
    }
    await edit(page).click();
    await page.getByRole("button", { name: `Approve this ${words}` }).click();
    await expect(page.locator("[data-land]")).toContainText("Approved in your name");
    expect((await now(sql, SECTION))["3"]).toMatchObject({ qr: changed.qr, status: "printed" });
  });
}

test("a library worksheet copy keeps its reason, comes first and is named in the line; it has no Edit", async ({ page }) => {
  await forgetPapers(sql, SECTION);
  const made = await papers(sql, SECTION, ["Alba", "Bea", "Cal"]);
  await sql`update sheet_template set source = 'library', code = 'U131LIB' where id = (select sheet_template_id from sheet_instance where qr_code = ${made.Cal})`;
  try {
    await page.goto((await whereIs(sql, made.Cal)).list);
    await expect(line(page)).toHaveText("3 copies wait for your approval: 2 can be edited while they wait; Cal's is a library worksheet and cannot.");
    const first = page.getByRole("table", { name: "Not printed yet" }).locator("tbody tr").first();
    await expect(first).toContainText("A library worksheet is not changed here. Change the level before print.");
    await expect(edit(page)).toHaveCount(2);
  } finally {
    await sql`update sheet_template set source = 'focus', code = null where id = (select sheet_template_id from sheet_instance where qr_code = ${made.Cal})`;
  }
});

test("a child holding two copies of one class practice: Edit opens the copy of its own row, and the edit stays on it", async ({ page }) => {
  await forgetPapers(sql, SECTION);
  const one = await papers(sql, SECTION, ["Alba"]);
  const two = await papers(sql, SECTION, ["Alba"]);
  const at = await whereIs(sql, one.Alba);
  for (const qr of [one.Alba, two.Alba]) {
    await page.goto(at.list);
    await page.locator(`a[data-edit-paper][href*="${qr}"]`).click();
    await expect(page.locator("[data-approve-paper]")).toBeVisible();
    await expect(page.locator("form input[name=qr]").first()).toHaveValue(qr);
    await tick(page, 1).check();
    await page.locator("[data-remove-question]").click();
    await expect(page.locator("[data-land]").first()).toContainText("Removed 1 question: the paper now holds 5.");
    const [{ next }] = await sql<{ next: string }[]>`select n.qr_code as next from sheet_instance s join sheet_instance n on n.id = s.replaced_by where s.qr_code = ${qr}`;
    await expect(page.locator("[data-land]").first()).toContainText(next);
  }
});

test("the kind is the copy's own and never the form's, and a copy of a class the person does not see is refused", async ({ page, browser }) => {
  await forgetPapers(sql, SECTION);
  const made = await papers(sql, SECTION, ["Alba"]);
  const at = await whereIs(sql, made.Alba);
  const body = `${Buffer.from(ELSEWHERE.email).toString("base64url")}.${Date.now() + 3_600_000}`;
  const mac = createHmac("sha256", process.env.E2E_AUTH_SECRET!).update(body).digest("hex");
  await aPerson(sql, ELSEWHERE);
  await page.goto(at.paper);
  await tick(page, 1).check();
  await page.locator("[data-remove-question]").evaluate((b: HTMLButtonElement) => {
    const kind = Object.assign(document.createElement("input"), { type: "hidden", name: "kind", value: "focus" });
    b.form!.append(kind);
  });
  // the same page, now someone else's session: the form she sends names a copy she does not see
  await page.context().addCookies([{ name: "cs_staff", value: `${body}.${mac}`, domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  await page.locator("[data-remove-question]").click();
  await expect(page).toHaveURL(/\/refused\?kind=papers&paper=1/);
  expect(await edits(sql, SECTION)).toBe(0);
  expect((await now(sql, SECTION))["1"].qr).toBe(made.Alba);
  const signedOut = await browser.newContext({ baseURL: `http://localhost:${WEB_PORT}`, storageState: { cookies: [], origins: [] } });
  const out = await signedOut.newPage();
  await out.goto(at.paper);
  await expect(out).toHaveURL(/login/);
  await signedOut.close();
});

test("on a phone Edit is full width and 44 tall, and nothing scrolls sideways", async ({ page }) => {
  await forgetPapers(sql, SECTION);
  const made = await papers(sql, SECTION, ["Alba", "Bea"]);
  const at = await whereIs(sql, made.Alba);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(at.list);
  await expect(edit(page).first()).toBeVisible();
  const box = (await edit(page).first().boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThan(200);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.goto(at.paper);
  await expect(page.locator("[data-approve-paper]")).toBeVisible();
  const ok = (await page.locator("[data-approve-paper]").boundingBox())!;
  expect(ok.height).toBeGreaterThanOrEqual(44);
  expect(ok.width).toBeGreaterThan(250);
});
