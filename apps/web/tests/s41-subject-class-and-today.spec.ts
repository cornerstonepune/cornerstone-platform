/**
 * S41 — the subject, the class and the search at the top of every screen; a paper waiting on My day; a phone
 * (goals/s1-subject-class-and-today.yaml). Slice S1 of the scope Nimish locked on 2026-10-22, from the flow map: "At the
 * top of every screen: Subject ▾ (Maths, English, …) · Class ▾ (G1, G2, … or every class) · a search box that finds a
 * child, an assessment or a paper code."
 *
 * A Grade 2 class of the test's own, made once and kept: Asha with a paper read this week (one answer settled, one waiting
 * for a person), Bina and Chetan with nothing yet.
 */
import { expect, test } from "@playwright/test";
import { menu } from "./menu";
import postgres from "postgres";
import { aClass, aReadPaper } from "./rows";
import { panel, workAt, workRow } from "./today-work";
import { SIGNED_IN } from "../playwright.config";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "S41-CLASS";
const OTHER = "S41-OTHER";
const QR = "CS41A001";
let kids: Record<string, string> = {};
let setName = "";

test.beforeAll(async () => {
  test.setTimeout(120_000);
  kids = await aClass(sql, SECTION, "G2", ["Asha", "Bina", "Chetan"]);
  await aClass(sql, OTHER, "G3", ["Dev"]);
  const [ws] = await sql<{ id: string; item_ids: string[]; set: string }[]>`
    select t.id, t.item_ids, s.name as set from sheet_template t join skill s on s.code = t.skill_set_code
    where t.source = 'library' and t.retired_at is null and t.band = 'G2' and cardinality(t.item_ids) >= 2 order by t.code limit 1`;
  setName = ws.set;
  // read again this week, so the paper is this week's: the reader supersedes the earlier scan, as it does on live
  await aReadPaper(sql, {
    qr: QR,
    child: kids.Asha,
    template: ws.id,
    items: ws.item_ids.slice(0, 2),
    reads: [{ status: "correct", read: "1" }, { status: "needs_teacher", read: "7" }],
  });
  await sql`update sheet_instance set section = ${SECTION}, kind = 'practice', week = date_trunc('week', now())::date where qr_code = ${QR}`;
});
test.afterAll(async () => {
  await sql.end();
});

type P = import("@playwright/test").Page;
const find = (page: P) => page.getByRole("search", { name: "Find a child or paper" });

test("every screen opens with the search in the bar, its heading in view, and no Class or Subject box (goals/nav3_what_needs_doing.yaml)", async ({ page }) => {
  for (const path of ["/my-day", "/", "/children/assessments", "/children", `/growth/${kids.Asha}`]) {
    await page.goto(path);
    await expect(page.locator("[data-viewing], #bar-subject, #bar-class"), path).toHaveCount(0);
    await expect(find(page).getByRole("combobox"), path).toBeVisible();
    // the search is the bar's, and the page's heading stands on its line where there is room (ADR 0321): both are in view as the page opens
    await expect(page.locator("[data-bar]").first().getByRole("search", { name: "Find a child or paper" }), path).toBeInViewport();
    await expect(page.getByRole("heading", { level: 1 }).first(), path).toBeInViewport();
  }
});

test("the search finds a child, an assessment and a paper by its code", async ({ page }) => {
  await page.goto("/my-day");
  const box = find(page).getByRole("combobox");
  const found = page.getByRole("listbox", { name: "Found" });

  await box.fill("Bina");
  await expect(found.getByRole("link", { name: new RegExp(`Bina.*${SECTION}`) })).toBeVisible();
  // the name is never in an address: a server logs addresses
  expect(page.url()).not.toContain("Bina");
  await found.getByRole("link", { name: new RegExp(`Bina.*${SECTION}`) }).click();
  await expect(page).toHaveURL(new RegExp(`/growth/${kids.Bina}$`));

  await find(page).getByRole("combobox").fill(QR.toLowerCase());
  await page.getByRole("listbox", { name: "Found" }).getByRole("link", { name: new RegExp(QR) }).click();
  await expect(page).toHaveURL(new RegExp(`/worksheets/${QR}$`));

  await find(page).getByRole("combobox").fill(setName.slice(0, 12));
  const assessment = page.getByRole("listbox", { name: "Found" }).getByRole("link", { name: new RegExp(`${SECTION}`) }).first();
  await expect(assessment).toContainText("Assessment");
  await assessment.click();
  await expect(page).toHaveURL(/\/children\/assessments\?/);
  await expect(page.getByRole("main")).toContainText(setName);

  await find(page).getByRole("combobox").fill("zzqqxx-no-such-thing");
  await expect(page.getByRole("status").filter({ hasText: "Nothing found" })).toBeVisible();
});

test("a paper waiting to be checked is on My day, and its class's own panel has the one next action", async ({ page }) => {
  await page.goto(`/today?class=${SECTION}`);
  await expect(workRow(page, "answers").first()).toBeVisible();
  await page.goto(workAt("check", `&class=${SECTION}`));
  const check = panel(page).locator("tr[data-kind=check]").filter({ hasText: SECTION });
  await expect(check.getByRole("link", { name: "Check this paper" })).toBeVisible();
});

test("on a phone the bar and the heading are at the top and every tap is big enough", async ({ browser }) => {
  const context = await browser.newContext({ storageState: SIGNED_IN, viewport: { width: 400, height: 800 } });
  const page = await context.newPage();
  try {
    for (const path of ["/today", "/children/assessments", "/children", "/"]) {
      await page.goto(path);
      const top = (await page.getByRole("banner").first().boundingBox())!;
      expect(top.y, path).toBeLessThan(8);
      const h1 = page.getByRole("heading", { level: 1 }).first();
      const end = await h1.evaluate((el) => el.getBoundingClientRect().top + parseFloat(getComputedStyle(el).lineHeight));
      expect(end, `${path}: heading's first line ends at ${end}`).toBeLessThanOrEqual(240); // the frame adds a row of the door's pages and the trail above the heading
      // on a phone the menu is the tab bar at the foot; the buttons, its tabs and the search are each big enough
      await expect(page.locator("nav[data-rail]")).toBeHidden();
      for (const field of [page.getByRole("button", { name: /account/ }), page.locator("nav[data-tabbar]").getByRole("link").first(), find(page).getByRole("combobox")]) {
        expect((await field.boundingBox())!.height, path).toBeGreaterThanOrEqual(44);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(400);
    }
    // and the drawer's pages are each a big tap
    await page.goto("/my-day");
    for (const link of await (await menu(page)).getByRole("link").all()) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  } finally {
    await context.close();
  }
});
