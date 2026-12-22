/**
 * U140 — the Check page opens with section 1, Paper details (ADR 0138 "Ticket design" A; S22 approved): whose paper, which assessment, its
 * scan, whether it is signed off and how many papers back are, the walk from paper back to paper back, and the child's other papers.
 *
 * The papers are the test's own (tests/check-page.ts): Asha's, Bina's and Chitra's copies of one worksheet, Bina's signed off; and Asha's
 * copy of a second worksheet, so Asha has two papers and the others one.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { KIND_WORDS } from "../lib/queries-papers";
import { assessmentSkillHref } from "../lib/skill-set-href";
import { weekWords } from "../lib/week";
import { aClass, aWorksheet } from "./rows";
import { SUMS, SUM_ITEMS, aCopy, open, right, seen, type Made } from "./check-page";

// Not @core: the browser core is at its budget. The coordinator runs it before merge, and the nightly suite.
test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1280, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());

const WEEK = "U140-WEEK";
let asha: Made, bina: Made, chitra: Made;

test.beforeAll(async ({ browser }) => {
  const kids = await aClass(sql, "U140-CHK", "G2", ["Asha", "Bina", "Chitra"]);
  const w = await aWorksheet(sql, { code: "U140-A", title: "U140 paper", date: "2026-12-01", band: "G2", week: WEEK, items: SUM_ITEMS });
  const later = await aWorksheet(sql, { code: "U140-B", title: "U140 later paper", date: "2026-12-02", band: "G2", week: WEEK, items: SUM_ITEMS });
  const wrote = ["84", "85", "95", "83", "82", "44"];
  const copy = (on: typeof w, qr: string, child: string) => aCopy(sql, browser, { qr, child, on, questions: SUMS, wrote, reads: SUMS.map((_, i) => (i ? right : seen(1))) });
  asha = await copy(w, "CSU140A1", kids.Asha);
  bina = await copy(w, "CSU140B2", kids.Bina);
  chitra = await copy(w, "CSU140C3", kids.Chitra);
  await sql`select confirm_results(${kids.Bina}::uuid, 'rows.ts', ${bina.capture}::uuid)`;
  await copy(later, "CSU140A4", kids.Asha);
});

const details = (page: Page) => page.getByRole("region", { name: "Paper details" });
const dd = (page: Page, term: string) => details(page).locator("dt", { hasText: new RegExp(`^${term}$`) }).locator("xpath=following-sibling::dd[1]");
const walk = (page: Page) => page.getByLabel("This child's papers");

test("section 1 is first on the Check tab and says the paper's facts in a fixed order: who and the paper's state, then the scan (S22 R7, ADR 0155)", async ({ page }) => {
  await open(page, asha);
  await expect(page.locator("[data-part=this-paper] > :first-child")).toHaveAttribute("data-section", "details");
  // one card: the first line says whose paper and its state, the second the scan; the numbered heading is for a screen reader only
  await expect(details(page).getByRole("heading", { level: 2 })).toHaveText("1 · Paper details");
  await expect(details(page).locator("[data-part=who] dt")).toHaveText(["Child", "This paper", "Assessment"]);
  await expect(details(page).locator("[data-part=scan] dt")).toHaveText(["Scanned", "Pages", "Sheet", "QR", "Signed off in this assessment"]);
  await expect(details(page).locator("dt")).toHaveText(["Child", "This paper", "Assessment", "Scanned", "Pages", "Sheet", "QR", "Signed off in this assessment"]);
  await expect(dd(page, "Child")).toContainText("Asha");
  await expect(dd(page, "Sheet")).toHaveText("CSU140A1");
  // the assessment as the board says it: grade · week · kind, the kind read from the paper's own address
  const kind = decodeURIComponent(new URL(page.url()).pathname.split("/")[3]).split("~")[0];
  await expect(dd(page, "Assessment")).toContainText(`Grade 2 · ${weekWords(WEEK)} · ${KIND_WORDS[kind]}`);
});

test("it says whether this paper is signed off, and how many of the papers back are", async ({ page }) => {
  await open(page, asha);
  await expect(dd(page, "This paper")).toHaveText("Not signed off");
  await expect(dd(page, "Signed off in this assessment")).toHaveText("1 of 3 papers back");
  await open(page, bina);
  await expect(dd(page, "This paper")).toHaveText("Signed off");
  await expect(dd(page, "Signed off in this assessment")).toHaveText("1 of 3 papers back");
});

test("it walks from paper back to paper back, in roll order", async ({ page }) => {
  await open(page, bina);
  await expect(details(page)).toContainText("Paper 2 of 3 back");
  await details(page).locator("[data-next-back]").click();
  await expect(dd(page, "Sheet")).toHaveText("CSU140C3");
  await expect(details(page)).toContainText("Paper 3 of 3 back");
  await expect(details(page).locator("[data-next-back]")).toHaveCount(0);
  await details(page).locator("[data-prev-back]").click();
  await expect(dd(page, "Sheet")).toHaveText("CSU140B2");
  await expect(details(page).getByRole("link", { name: "← Previous" })).toBeVisible();
  await expect(details(page).getByRole("link", { name: "Next paper back →" })).toBeVisible();
});

test("the child's other papers are walked from section 1, and the child and skill links left the leads for the card's first line", async ({ page }) => {
  await open(page, asha);
  await expect(walk(page)).toContainText("This child's other papers: 2 in all");
  await expect(walk(page).getByRole("link", { name: "next (2 of 2) →" })).toBeVisible();
  await expect(walk(page).getByRole("link", { name: /← previous/ })).toHaveCount(0);
  // the way to the child is on the card's first line, beside the assessment (S22 R7)
  await expect(details(page).locator("[data-part=who]").getByRole("link", { name: "This child" })).toBeVisible();
  const leads = page.locator("[data-part=leads]");
  await expect(leads.getByRole("link", { name: "The assessment" })).toBeVisible();
  await expect(leads.getByRole("link", { name: "This child" })).toHaveCount(0);
  await expect(leads.getByRole("link", { name: "The skill" })).toHaveCount(0);
  // a child with one paper: no walk, and the way to the child is still on the first line
  await open(page, chitra);
  await expect(walk(page)).toHaveCount(0);
  await expect(details(page).locator("[data-part=who]").getByRole("link", { name: "This child" })).toBeVisible();
});

test("The skill opens the skill set's own page, and a worksheet on no one skill set draws no such link (staging sweep, 22 Dec)", async ({ page }) => {
  // the link went to /setup/skills/<skill set's code>, a page keyed by another list's codes: "could not be found" on every assessment
  const [set] = await sql<{ code: string }[]>`select code from skill order by code limit 1`;
  expect(assessmentSkillHref(set.code)).toBe(`/setup/skill-sets/${encodeURIComponent(set.code)}`);
  expect(assessmentSkillHref('areas:["x"]')).toBeNull();
  expect(assessmentSkillHref("3f0c2a52-8a2e-4b0e-9a55-0d4d7a3f1c11")).toBeNull();
  await open(page, asha);
  await expect(details(page).getByRole("link", { name: "The skill", exact: true })).toHaveCount(0); // its worksheet names no skill set
  await page.goto(assessmentSkillHref(set.code)!);
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(/could not be found/);
});
