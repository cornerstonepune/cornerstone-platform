/**
 * U240 — a child's observations (ADR 0240). Checks, never layout:
 *   1 the coordinator adds an amber note from the child's Notes tab (was Observations; ADR 0268); it is listed with its area, theme, colour and "One note"
 *   2 three notes of the same theme on two days make a pattern, and the To support tag counts them, and What we are noticing says so in a sentence
 *   3 a red note says "Follow-up open"; closing it from Details says what was done, and the row says "Follow-up closed"
 *   4 a note withdrawn from Details leaves the table; "Marks and lesson notes" still shows the old timeline
 * A class of the spec's own (U240-OBS, Grade 2), one made-up child; notes written through the doors, taken out after.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { FAKE_FIRST_NAMES } from "./fake-names";
import { aClass } from "./rows";

test.use({ viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const SECTION = "U240-OBS";
const [ANU] = FAKE_FIRST_NAMES;
let child = "";

const tab = () => `/growth/${child}?tab=notes`;
const rows = (page: import("@playwright/test").Page) => page.locator("main table tbody tr");
const forget = async () => {
  await sql`alter table pii.observation disable trigger observation_kept`;
  await sql`delete from pii.observation where child_id = ${child} and supersedes is not null`;
  await sql`delete from pii.observation where child_id = ${child}`;
  await sql`alter table pii.observation enable trigger observation_kept`;
};

test.beforeAll(async () => {
  child = (await aClass(sql, SECTION, "G2", [ANU]))[ANU];
  await forget();
});
test.afterAll(async () => {
  await forget();
  await sql.end();
});

async function add(page: import("@playwright/test").Page, area: string, theme: string, colour: string, words: string) {
  await page.getByRole("button", { name: "Add observation" }).first().click();
  const box = page.getByRole("dialog");
  await box.getByLabel("Area").selectOption({ label: area });
  await box.getByLabel("Theme (optional)").selectOption({ label: theme });
  await box.locator(`input[data-obs-signal=${colour}]`).check();
  await box.getByLabel("What you saw").fill(words);
  await box.getByRole("button", { name: "Save observation" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
}

test("1. an amber note added from the tab is listed with its area, theme, colour and One note", async ({ page }) => {
  await page.goto(tab());
  await expect(page.locator("[data-child-tabs] [data-tab='notes']")).toHaveAttribute("aria-current", "page"); // the Notes tab (ADR 0268)
  await add(page, "Self-control", "Pushes in or grabs", "amber", "Pushed ahead in the lunch line; went back when asked");
  const row = rows(page).filter({ hasText: "Pushed ahead in the lunch line" });
  await expect(row).toContainText("Self-control");
  await expect(row).toContainText("Pushes in or grabs");
  await expect(row).toContainText("To support");
  await expect(row).toContainText("One note");
});

test("2. three notes of one theme on two days make a pattern, counted under To support and said as a finding", async ({ page }) => {
  const [{ id: me }] = await sql<{ id: string }[]>`select observed_by as id from pii.observation where child_id = ${child} limit 1`;
  await sql`insert into pii.observation (tenant_id, child_id, observed_on, area, theme, signal, words, source, observed_by)
            select tenant_id, child_id, observed_on - 3, area, theme, signal, 'Pushed in at the slide', source, observed_by
            from pii.observation where child_id = ${child} and observed_by = ${me} limit 1`;
  await page.goto(tab());
  await add(page, "Self-control", "Pushes in or grabs", "amber", "Grabbed the ball from the line again");
  await expect(rows(page).filter({ hasText: "Grabbed the ball" })).toContainText("Pattern · 3");
  await expect(page.getByRole("link", { name: /To support\s*3/ })).toBeVisible();
  const finding = page.locator('[data-finding="support"]');
  await expect(finding).toContainText("Pattern · to support");
  await expect(finding).toContainText(": pushes in or grabs.");
  await expect(finding).toContainText("3 notes on 2 days");
  await expect(finding).toContainText("Next step");
});

test("3. a red note opens a follow-up; closing it from Details says what was done", async ({ page }) => {
  await page.goto(tab());
  await add(page, "Self-control", "Hurts others when upset", "red", "Pushed a classmate who fell");
  const row = rows(page).filter({ hasText: "Pushed a classmate who fell" });
  await expect(row).toContainText("Needs an adult");
  await expect(row).toContainText("Follow-up open");
  await expect(page.locator('[data-finding="red"]')).toContainText("Pushed a classmate who fell");
  await row.getByRole("button", { name: "Details" }).click();
  const box = page.getByRole("dialog");
  await box.getByLabel("What was done").fill("Spoke with both families the same day");
  await box.getByRole("button", { name: "Close the follow-up" }).click();
  await expect(rows(page).filter({ hasText: "Pushed a classmate who fell" })).toContainText("Follow-up closed");
});

test("4. a withdrawn note leaves the table; Marks and lesson notes still shows the timeline", async ({ page }) => {
  await page.goto(tab());
  const row = rows(page).filter({ hasText: "Grabbed the ball" });
  await row.getByRole("button", { name: "Details" }).click();
  const box = page.getByRole("dialog");
  await box.getByRole("button", { name: "Withdraw it" }).click();
  await box.getByLabel("Why it is withdrawn").fill("Wrong child");
  await box.getByRole("button", { name: "Withdraw it" }).click();
  await expect(rows(page).filter({ hasText: "Grabbed the ball" })).toHaveCount(0);
  await page.getByRole("link", { name: "Marks and lesson notes" }).click();
  await expect(page.getByRole("region", { name: "Marks and lesson notes" })).toBeVisible();
});
