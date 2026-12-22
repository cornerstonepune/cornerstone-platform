/**
 * U169 — SO-care frame 7: a parent joins an after-school club for a child at /parent/care/clubs (ticket #1138; ADR 0159
 * items 12-13, ADR 0170). Never layout. The checks:
 *   1 from /parent, "Clubs" opens the page; each child of the family is a region named by the child; each club shows its
 *     monthly fee as the club's row holds it (₹1,500, Chess ₹1,800); a club the child is in says "In it" and offers
 *     "Stop after <Month>"; one the child may join offers "Join from <Month>"; one the child is too young for says
 *     "From age 5" and offers no join
 *   2 "Join from <Month>" puts the child in the club and charges the club's fee once for that month, in the database
 *     (one `after_school` line of ₹1,500 on the place); the page then says "In it"
 *   3 a page opened while the window was open, sent after it closed: refused in words that send the parent to WhatsApp,
 *     and no place and no charge
 * Made-up rows only (tests/club-rows.ts); the parent's cookie is signed as the site signs it.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClubs, clubMoney, forgetClubs, holdWindow, monthName, officeJoins, type ClubRows } from "./club-rows";
import { parentSignedIn } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U169${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: ClubRows;

test.beforeAll(async () => {
  d = await aClubs(sql, TAG);
  // Riya is in Taekwondo from next month, put there by the office (charged at once)
  await officeJoins(sql, d, d.riya, d.taekwondo, d.nextMonth);
});
test.afterAll(async () => {
  await forgetClubs(sql, d);
  await sql.end();
});

/** A child's line for one club, in that child's own card. */
const clubOf = (page: Page, child: string, club: string) => page.getByRole("region", { name: `${child}${TAG}'s clubs` }).getByRole("listitem").filter({ hasText: `${club}${TAG}` });

test("1. a parent sees each child's clubs with their monthly fee and the child's places", async ({ browser }) => {
  const next = monthName(d.nextMonth);
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent");
  await page.getByRole("link", { name: "Clubs", exact: true }).first().click();
  await expect(page).toHaveURL(/\/parent\/care\/clubs$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("After-school clubs");

  // one list for the family: a row names its child, then its club
  const taekwondo = clubOf(page, "Riya", "Taekwondo");
  // the days are a week strip named in full (u180); the times stay in words
  await expect(taekwondo.getByRole("img", { name: /Tuesday, Thursday/ })).toBeVisible();
  await expect(taekwondo).toContainText("3:00–4:00");
  await expect(taekwondo).toContainText("₹1,500");
  await expect(taekwondo).toContainText("In it");
  await expect(taekwondo.getByRole("button", { name: `Stop after ${next}` })).toBeVisible();
  const skating = clubOf(page, "Riya", "Skating");
  await expect(skating).toContainText("₹1,500");
  await expect(skating.getByRole("button", { name: `Join from ${next}` })).toBeVisible();
  const chess = clubOf(page, "Riya", "Chess");
  await expect(chess).toContainText("₹1,800");
  await expect(chess).toContainText("From age 5");
  await expect(chess.getByRole("button", { name: /Join/ })).toHaveCount(0);

  // Arjun is seven: Chess is open to him
  await expect(clubOf(page, "Arjun", "Chess").getByRole("button", { name: `Join from ${next}` })).toBeVisible();
  await context.close();
});

test("2. joining charges the club's fee once for the month, in the database", async ({ browser }) => {
  const next = monthName(d.nextMonth);
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/care/clubs");
  const skating = clubOf(page, "Riya", "Skating");
  await skating.getByRole("button", { name: `Join from ${next}` }).click();
  await expect(skating).toContainText("In it");
  const held = await clubMoney(sql, d.riya, d.skating);
  expect(held.places).toEqual([expect.objectContaining({ from_month: d.nextMonth })]);
  expect(held.lines).toEqual([{ kind: "service", service: "after_school", amount: "1500.00", service_month: d.nextMonth }]);
  await context.close();
});

test("3. after the window closes, joining is refused in words that send the parent to WhatsApp", async ({ browser }) => {
  const next = monthName(d.nextMonth);
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/care/clubs");
  const chess = clubOf(page, "Arjun", "Chess");
  const join = chess.getByRole("button", { name: `Join from ${next}` });
  await expect(join).toBeVisible();
  await holdWindow(sql, d.tenant, 0);
  try {
    await join.click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText(`${next} club places closed on`);
    await expect(page.getByRole("main").getByRole("alert")).toContainText("message the school on WhatsApp");
    expect(await clubMoney(sql, d.arjun, d.chess)).toEqual({ places: [], lines: [] });
  } finally {
    await holdWindow(sql, d.tenant, 31);
  }
  await context.close();
});
