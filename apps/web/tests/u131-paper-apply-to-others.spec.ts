/**
 * U131 (ADR 0131, S22 states 6 to 14, 17, 18): after a change to one copy of one paper for all, the page asks "Apply the same change to the
 * others?"; the ticked ones are changed all or none. The engine's own rules are tests/test_edit_paper_others.py.
 */
import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { WEB_PORT } from "../playwright.config";
import { TEST_STAFF } from "./global-setup";
import { applyAs, approve, edits, forgetPapers, now, papers, printOpened, whereIs } from "./paper-edit-rows";
import { aPerson, forgetPerson } from "./rows";

test.use({ viewport: { width: 1280, height: 900 } });
test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 3 });
const SECTION = "U131-OTHERS";
const AWAY = "U131-AWAY";
const NAMES = ["Alba", "Bea", "Cal", "Eli", "Finn", "Gus"];
const OTHERS_ED = { email: "u131-away@cornerstone.test", name: "U131 Away", role: "educator", classes: [AWAY] };
let made: Record<string, string> = {};
let cal = "";
const fresh = async (how: Parameters<typeof papers>[3] = {}, names = NAMES) => {
  await forgetPapers(sql, SECTION);
  made = await papers(sql, SECTION, names, how);
  cal = (await whereIs(sql, made.Cal)).paper;
};
test.afterAll(async () => {
  for (const s of [SECTION, AWAY]) await forgetPapers(sql, s);
  await forgetPerson(sql, OTHERS_ED.email);
  await sql.end();
});

const tick = (page: Page, n: number) => page.getByRole("checkbox", { name: `Remove question ${n}`, exact: true });
const panel = (page: Page) => page.locator("[data-to-the-others]");
const child = (page: Page, name: string) => panel(page).getByRole("checkbox", { name, exact: true });
const row = (page: Page, name: string) => panel(page).locator("tr[data-copy]", { hasText: name });
const apply = (page: Page) => panel(page).locator("[data-apply-others]");

/** Cal's two 2-digit adds (questions 5 and 6) removed. */
async function removed(page: Page) {
  await page.goto(cal);
  for (const n of [5, 6]) await tick(page, n).check();
  await page.locator("[data-remove-question]").click();
  await expect(page.locator("[data-land]").first()).toContainText("Removed 2 questions: the paper now holds 4.");
}

test("the others who can take it are ticked, those who cannot come first with why, and Apply changes the ticked ones", async ({ page }) => {
  await fresh();
  await approve(sql, made.Alba);
  await printOpened(sql, made.Finn);
  // Gus's copy was changed before: it no longer holds question 6
  await page.goto((await whereIs(sql, made.Gus)).paper);
  await tick(page, 6).check();
  await page.locator("[data-remove-question]").click();
  await expect(panel(page)).toBeVisible();
  await removed(page);
  await expect(panel(page).getByRole("heading", { name: "Apply the same change to the others?" })).toBeVisible();
  await expect(panel(page)).toContainText("The change: 2 questions removed (");
  await expect(panel(page).locator("[data-takeaway]")).toHaveText("3 of 5 other copies can take the same change; 1 of those 3 is approved now.");
  expect(await panel(page).locator("tr[data-copy] label").allTextContents()).toEqual(["Finn", "Gus", "Alba", "Bea", "Eli"]);
  for (const n of ["Finn", "Gus"]) {
    await expect(child(page, n)).toBeDisabled();
    await expect(child(page, n)).not.toBeChecked();
  }
  await expect(row(page, "Finn")).toContainText("Printed: its print was opened.");
  await expect(row(page, "Finn").locator("[data-block=StatusChip]").first(), "printed is grey").toHaveAttribute("data-tone", "quiet");
  await expect(row(page, "Gus")).toContainText("No longer holds the questions removed: it was changed on");
  for (const n of ["Alba", "Bea", "Eli"]) await expect(child(page, n)).toBeChecked();
  await expect(row(page, "Alba")).toContainText("Approved: will wait for approval again.");
  await expect(panel(page).locator("[data-cost]")).toHaveText("Each child ticked gets a new copy with its own code. 1 of them is approved and will wait for approval again.");
  await child(page, "Eli").uncheck();
  await expect(row(page, "Eli")).toContainText("not changed");
  await expect(apply(page)).toHaveText("Apply to 2 children");
  const before = await now(sql, SECTION);
  await apply(page).click();
  const done = page.locator("[data-others-changed]");
  await expect(done).toContainText("Changed 2 more copies, each with a new code. Both now wait for approval: Alba was approved before.");
  await expect(done).toContainText("Eli, Finn and Gus were not changed.");
  await expect(done).toContainText("2 copies changed, 1 of them taken back from approved.");
  await expect(done.locator("[data-land]")).toBeFocused();
  const after = await now(sql, SECTION);
  for (const roll of ["1", "2"]) {
    expect(after[roll]).toMatchObject({ n: 4, status: "new", by: null });
    await expect(done).toContainText(before[roll].qr);
    await expect(done).toContainText(after[roll].qr);
  }
  for (const roll of ["4", "5", "6"]) expect(after[roll].qr).toBe(before[roll].qr);
  expect(await edits(sql, SECTION)).toBe(4);
  await expect(page.getByRole("button", { name: /approve all/i })).toHaveCount(0);
  await done.getByRole("link", { name: "Back to the class practice to approve" }).click();
  await expect(page.getByText("Each child’s copy")).toBeVisible();
});

test("unticked down to none Apply is off; Not now changes nobody and focus goes back to the first change", async ({ page }) => {
  await fresh({}, ["Alba", "Bea", "Cal"]);
  await approve(sql, made.Alba);
  await removed(page);
  for (const n of ["Alba", "Bea"]) await child(page, n).uncheck();
  await expect(apply(page)).toBeDisabled();
  await expect(apply(page)).toHaveText("Apply to 0 children");
  await expect(panel(page).locator("[data-takeaway]")).toHaveText("0 of 2 copies that can take it are ticked.");
  await expect(panel(page)).toContainText("No child is ticked. Tick at least one, or choose Not now.");
  await expect(row(page, "Alba")).toContainText("Stays approved.");
  await panel(page).getByRole("link", { name: "Not now" }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator("[data-land]")).toContainText("Removed 2 questions");
  await expect(page.locator("[data-land]")).toBeFocused();
  expect(await edits(sql, SECTION)).toBe(1);
  expect((await now(sql, SECTION))["1"].qr).toBe(made.Alba);
});

test("every other copy unable: all listed with why, nothing to tick, only Close", async ({ page }) => {
  await fresh({}, ["Alba", "Bea", "Cal"]);
  for (const n of ["Alba", "Bea"]) await printOpened(sql, made[n]);
  await removed(page);
  await expect(panel(page).locator("[data-takeaway]")).toHaveText("None of the 2 other copies can take this change: nothing to tick.");
  await expect(apply(page)).toHaveCount(0);
  await expect(panel(page).getByRole("link", { name: "Not now" })).toHaveCount(0);
  await panel(page).getByRole("link", { name: "Close" }).click();
  await expect(panel(page)).toHaveCount(0);
});

test("each child's own paper: no question, and the page says so", async ({ page }) => {
  await fresh({ way: "each" }, ["Alba", "Bea", "Cal"]);
  await removed(page);
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator("[data-land]")).toContainText("Each child in this class practice had a paper of their own, so no other copy is changed.");
});

test("after an Add: where it goes is said, and a child given it lately stays ticked with the days", async ({ page }) => {
  await fresh({}, ["Alba", "Bea", "Cal"]);
  const [area] = await sql<{ topic: string }[]>`select topic_code as topic from skill where code = 'MUL.2D1D'`;
  const [q] = await sql<{ id: string }[]>`
    select d.id from drawable_item d where d.skill_set_code = 'MUL.2D1D' and d.difficulty = 'Medium'
      and not d.id = any((select item_ids from sheet_template t join sheet_instance si on si.sheet_template_id = t.id where si.qr_code = ${made.Cal})::uuid[])
    order by d.item_key limit 1`;
  await sql`insert into item_exposure (tenant_id, child_id, item_id, week, created_at) select tenant_id, child_id, ${q.id}, '2020-01-06', now() - interval '9 days' from sheet_instance where qr_code = ${made.Bea}`;
  await page.goto(`${cal}?etopic=${area.topic}&eskill=MUL.2D1D&elevel=Medium&eq=${q.id}`);
  await page.locator("select[name=at]").selectOption("5");
  await page.locator("[data-add-question]").click();
  await expect(page.locator("[data-land]")).toContainText("as question 5: the paper now holds 7.");
  await expect(panel(page)).toContainText("The change: 1 question added:");
  await expect(panel(page)).toContainText("Where it goes: at number 5 on every copy, as on Cal’s; on a copy shorter than that, at the end.");
  await expect(panel(page).locator("[data-takeaway]")).toHaveText("2 of 2 other copies can take the added question; 1 of those 2 was given it in the last 21 days.");
  await expect(child(page, "Bea")).toBeChecked();
  await expect(row(page, "Bea")).toContainText("given this question 9 days ago");
  await apply(page).click();
  await expect(page.locator("[data-others-changed]")).toContainText("Changed 2 more copies");
  expect((await now(sql, SECTION))["2"].n).toBe(7);
});

test("all or none: one ticked copy printed meanwhile stops the whole, and the question is asked again without it", async ({ page }) => {
  await fresh({}, ["Alba", "Bea", "Cal", "Eli"]);
  await removed(page);
  const before = await now(sql, SECTION);
  await printOpened(sql, made.Bea);
  await apply(page).click();
  await expect(panel(page)).toContainText("Nothing was changed for the others. Bea's copy was printed while you were choosing, so none of the 3 was changed. Cal's own change stands. Choose again:");
  await expect(panel(page).locator("[data-land]")).toBeFocused();
  await expect(panel(page).locator("[data-takeaway]")).toHaveText("2 of 3 other copies can still take it.");
  await expect(panel(page).locator("tr[data-copy] label").first()).toHaveText("Bea");
  await expect(row(page, "Bea")).toContainText("Printed while you were choosing: its print was opened.");
  expect(await now(sql, SECTION), "nobody was changed, and Cal's own change stands").toEqual(before);
  await expect(apply(page)).toHaveText("Apply to 2 children");
  await apply(page).click();
  await expect(page.locator("[data-others-changed]")).toContainText("Changed 2 more copies");
});

test("a slow answer is never 'nothing changed': read again shows what became of the copies", async ({ page }) => {
  test.setTimeout(90_000);
  await fresh({}, ["Alba", "Bea", "Cal"]);
  await removed(page);
  let letGo = () => {};
  const held = sql.begin(async (tx) => {
    await tx`select 1 from sheet_instance where qr_code = ${made.Alba} for update`;
    await new Promise<void>((r) => (letGo = r));
  });
  try {
    await apply(page).click();
    await expect(page.getByText("The change to the others may still be made.")).toBeVisible({ timeout: 45_000 });
    await expect(panel(page)).toHaveCount(0);
    await expect(page.getByText("Removed 2 questions:")).toBeVisible();
  } finally {
    letGo();
    await held;
  }
  await expect.poll(async () => (await now(sql, SECTION))["2"]?.n, { timeout: 30_000 }).toBe(4);
  await page.getByRole("link", { name: "Read the copies again" }).click();
  await expect(page.locator("[data-others-changed]")).toContainText("Changed 2 more copies");
  await page.goto(`${cal}?unsure=down&what=others`);
  await expect(page.getByText("Your change to the others was not confirmed.")).toBeVisible();
});

test("slow, read again before it was made, and Apply pressed again: the copies are made once and listed, and nothing denies them", async ({ page }) => {
  test.setTimeout(120_000);
  await fresh({}, ["Alba", "Bea", "Cal"]);
  await removed(page);
  let letGo = () => {};
  const held = sql.begin(async (tx) => {
    await tx`select 1 from sheet_instance where qr_code = ${made.Alba} for update`;
    await new Promise<void>((r) => (letGo = r));
  });
  try {
    await apply(page).click();
    await expect(page.getByText("The change to the others may still be made.")).toBeVisible({ timeout: 45_000 });
    await expect(page.locator("[data-land] [role=alert]")).toHaveClass(/state-wait-bg/);
    await page.getByRole("link", { name: "Read the copies again" }).click();
    await expect(apply(page)).toHaveText("Apply to 2 children");
    await apply(page).click(); // both are waiting now, this one behind the first
    await page.waitForTimeout(500);
  } finally {
    letGo();
    await held;
  }
  await expect(page.locator("[data-others-changed]")).toContainText("Changed 2 more copies", { timeout: 45_000 });
  await expect(page.getByText(/Nothing was changed for the others/)).toHaveCount(0);
  const after = await now(sql, SECTION);
  for (const roll of ["1", "2"]) await expect(page.locator("[data-others-changed]")).toContainText(after[roll].qr);
  expect(await edits(sql, SECTION), "each copy changed once").toBe(3);
});

test("a click refused after an earlier one was made: the copies changed are listed with the refusal, never 'nothing was changed'", async ({ page }) => {
  await fresh();
  await removed(page);
  await child(page, "Gus").uncheck();
  applyAs(TEST_STAFF.email, (await now(sql, SECTION))["3"].qr, [made.Alba]); // the earlier click, answered too late to be read
  await printOpened(sql, made.Bea);
  await apply(page).click();
  await expect(page.getByText("This click changed nobody. Bea's copy was printed while you were choosing")).toBeVisible();
  await expect(page.locator("[data-others-changed]")).toContainText("Changed 1 more copy, each with a new code.");
  await expect(page.locator("[data-others-changed]")).toContainText((await now(sql, SECTION))["1"].qr);
  await expect(page.getByText("Nothing was changed for the others")).toHaveCount(0);
});

test("refused while an earlier click has no answer yet: this click changed nobody, and the earlier may still be made", async ({ page }) => {
  await fresh({}, ["Alba", "Bea", "Cal"]);
  await removed(page);
  await page.goto(`${cal}?unsure=slow&what=others`);
  await page.getByRole("link", { name: "Read the copies again" }).click();
  await expect(apply(page)).toHaveText("Apply to 2 children");
  await printOpened(sql, made.Bea);
  await apply(page).click();
  await expect(panel(page)).toContainText("This click changed nobody. Bea's copy was printed while you were choosing");
  await expect(panel(page)).toContainText("The earlier one, which had no answer, may still be made.");
  await expect(page.getByText("Nothing was changed for the others")).toHaveCount(0);
  await panel(page).getByRole("link", { name: "Read the copies again" }).click();
  await expect(apply(page)).toHaveText("Apply to 1 child");
});

test("a form changed by hand changes nobody: a copy of a class the person does not see, a copy of another paper, and what is no code", async ({ page, browser }) => {
  await fresh({}, ["Alba", "Bea", "Cal"]);
  const away = await papers(sql, AWAY, ["Dot", "Eve"]).catch(async () => (await forgetPapers(sql, AWAY), papers(sql, AWAY, ["Dot", "Eve"])));
  await aPerson(sql, OTHERS_ED);
  const body = `${Buffer.from(OTHERS_ED.email).toString("base64url")}.${Date.now() + 3_600_000}`;
  const mac = createHmac("sha256", process.env.E2E_AUTH_SECRET!).update(body).digest("hex");
  const context = await browser.newContext({ baseURL: `http://localhost:${WEB_PORT}`, viewport: { width: 1280, height: 900 } });
  await context.addCookies([{ name: "cs_staff", value: `${body}.${mac}`, domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  const theirs = await context.newPage();
  const forged = async (p: Page, value: string) => {
    await panel(p).locator("input[name=qrs]").first().evaluate((i: HTMLInputElement, v) => (i.value = v), value);
    await apply(p).click();
  };
  await theirs.goto((await whereIs(sql, away.Dot)).paper);
  await tick(theirs, 1).check();
  await theirs.locator("[data-remove-question]").click();
  await expect(panel(theirs)).toBeVisible();
  const before = [await now(sql, SECTION), await now(sql, AWAY)];
  await forged(theirs, made.Alba);
  await expect(theirs).toHaveURL(/\/refused\?kind=papers&paper=1/);
  await context.close();
  await removed(page);
  before[0] = await now(sql, SECTION);
  await forged(page, away.Eve);
  await expect(panel(page)).toContainText("is not a copy of this paper for all");
  await forged(page, "not-a-code");
  await expect(page).toHaveURL(/\/children\/assessments$/);
  expect([await now(sql, SECTION), await now(sql, AWAY)]).toEqual(before);
});

test("on a phone the question is under the notice, nothing scrolls sideways, rows and buttons are 44 tall, and the order is ticks, Apply, Not now", async ({ page }) => {
  await fresh({}, ["Alba", "Bea", "Cal"]);
  await page.setViewportSize({ width: 390, height: 844 });
  await removed(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const order = await page.locator("[data-land], [data-to-the-others] input[name=qrs], [data-apply-others], [data-not-now], [data-remove-question]").evaluateAll((els) => els.map((e) => ["data-land", "data-apply-others", "data-not-now", "data-remove-question"].find((a) => e.hasAttribute(a)) ?? "tick"));
  expect(order).toEqual(["data-land", "tick", "tick", "data-apply-others", "data-not-now", "data-remove-question"]);
  for (const el of [apply(page), panel(page).locator("[data-not-now]"), panel(page).locator("label").first()]) expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect((await apply(page).boundingBox())!.width).toBeGreaterThan(250);
});
