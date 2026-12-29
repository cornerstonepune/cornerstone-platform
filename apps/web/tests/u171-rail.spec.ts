/**
 * U171 — the menu is a left rail grouped by job (ADR 0171, Nimish 8 Dec 2026; supersedes u105's top bar, CP-66).
 * Arranged again by ADR 0321 (Nimish, 29 Dec 2026): Today, People, School day, Learning, Money, each line a drawing and its name; the person's own Leave,
 * Claims and Stock are in the person's menu, and School setup (staff included), Documents and Help are the rail's foot. Where the window has room (1400 px)
 * the menu is open; under that it is a strip, each drawing with its name under it. A toggle at its foot (and the "[" key) folds or opens it, pushing the page
 * over, and the choice is kept. It never opens a second menu over the page on hover (Nimish, 10 Dec 2026: "its like one appears above the other"). Under
 * 901 px it is a tab bar of at most five (four lines and More).
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import postgres from "postgres";
import { createHmac } from "node:crypto";
import { aClass, aPerson, teaches } from "./rows";
import { BAR, GROUPS, menu, MINE, SECTIONS, sectionNames, you } from "./menu";
import { SECTIONS as LINES } from "../lib/menu";

const WIDE = { width: 1440, height: 900 };
const NARROW = { width: 1000, height: 800 };
const PHONE = { width: 400, height: 800 };
const rail = (page: Page) => page.locator("nav[data-rail]");

const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const CLASS = "U171-CLASS";
const EDUCATOR = { email: "u171-educator@cornerstone.test", name: "Rail Educator", role: "educator", classes: [CLASS], subjects: ["NUM"] };
test.beforeAll(async () => {
  await aClass(sql, CLASS, "G2", ["Uma"]);
  await aPerson(sql, EDUCATOR);
});
test.afterAll(async () => {
  await sql.end();
});
/** An educator who teaches one class: signed in as the site signs one in (tests/u60-ui-wave-1-flow.spec.ts). */
async function asEducator(browser: Browser, viewport = WIDE) {
  const body = `${Buffer.from(EDUCATOR.email).toString("base64url")}.${Date.now() + 3_600_000}`;
  const mac = createHmac("sha256", process.env.E2E_AUTH_SECRET!).update(body).digest("hex");
  const context = await browser.newContext({ baseURL: "http://localhost:3100", viewport });
  await context.addCookies([{ name: "cs_staff", value: `${body}.${mac}`, domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return { context, page: await context.newPage() };
}
const headings = (page: Page) => rail(page).locator("[data-rail-group] [data-rail-heading]").allTextContents();

test("1. at 1440 the menu is open at the left, outside the bar: headings and names; its toggle folds it to named drawings, kept", { tag: "@core" }, async ({ page }) => {
  await page.setViewportSize(WIDE);
  await page.goto("/my-day");
  const nav = rail(page);
  await expect(nav).toBeVisible();
  await expect(page.locator("header[data-bar] nav[data-rail]"), "the menu is not in the bar").toHaveCount(0);
  await expect(page.locator("nav[data-topnav]")).toHaveCount(0);
  await expect(page.locator("nav[data-tabbar]")).toBeHidden();
  expect(await headings(page)).toEqual([...GROUPS.coordinator]);
  expect(await sectionNames(nav)).toEqual([...SECTIONS.coordinator]);
  // open by default where there is room: nobody has to know what a drawing means
  const myDay = nav.getByRole("link", { name: /^My day/ });
  const toggle = nav.locator("[data-rail-toggle]");
  await expect(nav.locator("[data-brand-mark]")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(myDay.locator("[data-section-label]")).toBeVisible();
  await expect(nav.locator("[data-rail-heading]").first()).toBeVisible();
  // folded, each drawing carries its short name; hovering opens nothing; it stays folded on the next page
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(myDay.locator(".rail-name")).toBeVisible();
  await expect(myDay.locator("[data-section-label]")).toBeHidden();
  await myDay.hover();
  await expect(myDay.locator("[data-section-label]"), "hover opens nothing").toBeHidden();
  await page.goto("/children");
  await expect(rail(page).locator("[data-rail-toggle]"), "the choice is kept").toHaveAttribute("aria-expanded", "false");
  await expect(rail(page).getByRole("link", { name: /^My day/ }).locator("[data-section-label]")).toBeHidden();
  // "[" opens it again
  await page.keyboard.press("[");
  await expect(rail(page).locator("[data-rail-toggle]")).toHaveAttribute("aria-expanded", "true");
  await expect(rail(page).getByRole("link", { name: /^My day/ }).locator("[data-section-label]")).toBeVisible();
  // the foot: School setup for the coordinator, Documents, and Help
  for (const name of ["School setup", "Documents", "Help"]) await expect(nav.locator("[data-rail-foot]").getByRole("link", { name })).toBeVisible();
});

test("2. an educator who teaches sees no line of the office; their Leave and Claims are in the person's menu", { tag: "@core" }, async ({ browser }) => {
  const { context, page } = await asEducator(browser);
  try {
    await page.goto("/my-day");
    expect(await headings(page)).toEqual([...GROUPS.educator]);
    expect(await sectionNames(rail(page))).toEqual([...SECTIONS.educator]);
    for (const name of ["Money", "Staff", "Fees", "Daycare, clubs, bus", "Families", "Stock", "Leave", "Claims"]) await expect(rail(page).getByRole("link", { name }), name).toHaveCount(0);
    const box = await you(page);
    for (const name of MINE.educator) await expect(box.getByRole("link", { name, exact: true }), name).toBeVisible();
    await expect(rail(page).locator("[data-rail-group=money]")).toHaveCount(0);
    await expect(rail(page).locator("[data-rail-foot]").getByRole("link", { name: "School setup" })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("3. the line you are on is marked at 1440 and at 1000 (where it starts as a strip, each drawing named under it, never opening on hover)", { tag: "@core" }, async ({ page }) => {
  for (const vp of [WIDE, NARROW])
    for (const [at, label] of [["/fees", "Money"], ["/fees/care", "Daycare, clubs, bus"], ["/fees/transport", "Daycare, clubs, bus"], ["/children", "Children"], ["/children/parents", "Messages"], ["/attendance", "Attendance"], ["/children/register", "Attendance"], ["/fees/receipts", "Money"], ["/staff/leave", "Attendance"], ["/notices", "Messages"], ["/setup/curriculum", "Curriculum"], ["/setup/families", "Families"]] as const) {
      await page.setViewportSize(vp);
      await page.goto(at);
      const on = rail(page).locator("a[aria-current=page]");
      await expect(on, `${at} at ${vp.width}`).toHaveCount(1);
      await expect(on, `${at} at ${vp.width}`).toHaveAccessibleName(new RegExp(`^${label}`));
      await expect(rail(page).locator("[data-section-group][data-lit]"), `${at} at ${vp.width}`).toHaveCount(1);
    }
  // Staff, their roles and the classes are School setup's (ADR 0321): its line in the foot is marked, and no other
  for (const at of ["/setup", "/setup/staff", "/setup/roles", "/staff/one-to-one", "/setup/classes"]) {
    await page.goto(at);
    await expect(rail(page).locator("a[aria-current=page]"), at).toHaveCount(1);
    await expect(rail(page).locator("a[aria-current=page]"), at).toHaveAccessibleName("School setup");
  }
  // the person's own pages light no line of the rail: they are the person's menu's
  for (const at of ["/money"]) {
    await page.goto(at);
    await expect(rail(page).locator("a[aria-current=page]"), at).toHaveCount(0);
  }
  // 1000: the same strip, each icon with its short name under it; the pointer and the keyboard focus open nothing over the page
  await page.setViewportSize(NARROW);
  await page.goto("/fees");
  const fees = rail(page).getByRole("link", { name: /^Money/ });
  await expect(fees.locator("[data-section-label]")).toBeHidden();
  await expect(fees.locator(".rail-name")).toBeVisible();
  await fees.hover();
  await expect(fees.locator("[data-section-label]"), "hover opens nothing").toBeHidden();
  await rail(page).getByRole("link", { name: /^Children/ }).focus();
  await expect(rail(page).getByRole("link", { name: /^Children/ }).locator("[data-section-label]"), "focus opens nothing").toBeHidden();
});

test("4. at 400 px the tab bar has at most five items, four lines and More, and More opens the rest, grouped", { tag: "@core" }, async ({ page }) => {
  await page.setViewportSize(PHONE);
  for (const at of ["/my-day", "/children", "/fees", "/children/assessments"]) {
    await page.goto(at);
    const bar = await menu(page);
    await expect(bar, at).toBeVisible();
    await expect(rail(page), at).toBeHidden();
    const items = bar.locator("ul > li");
    expect(await items.count(), at).toBeLessThanOrEqual(5);
    expect(await bar.getByRole("link").count(), at).toBe(4);
    await expect(bar.getByRole("button", { name: "More" }), at).toBeVisible();
  }
  await page.goto("/my-day");
  const bar = await menu(page);
  const names = await sectionNames(bar);
  expect(names.slice(0, 4)).toEqual(BAR.coordinator.slice(0, 4));
  await bar.getByRole("button", { name: "More" }).click();
  const sheet = page.locator("[data-tabbar-sheet]");
  await expect(sheet).toBeVisible();
  const rest = await sheet.locator("[data-section-label]").allTextContents();
  expect([...names.slice(0, 4), ...rest]).toEqual([...BAR.coordinator]);
  expect(await sheet.locator("[data-rail-heading]").allTextContents()).toEqual(["People", "School day", "Learning"]);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await bar.getByRole("button", { name: "More" }).click();
  await sheet.getByRole("link", { name: /^Money/ }).click();
  await page.waitForURL((u) => u.pathname === "/fees");
  await expect(sheet, "following a line closes the sheet").toBeHidden();
});

test("5. only My day carries a count, and no word of the menu names a subject", { tag: "@core" }, async ({ page }) => {
  await page.setViewportSize(WIDE);
  await page.goto("/children");
  const nav = await menu(page);
  expect(await nav.getByTestId("waiting").count()).toBeLessThanOrEqual(1);
  expect(await nav.getByTestId("waiting").count()).toBe(await nav.getByRole("link", { name: /^My day/ }).getByTestId("waiting").count());
  for (const text of [await nav.innerText(), await page.locator("[data-bar]").first().innerText()]) expect(text).not.toMatch(/\b(maths|english|hindi|science|evs)\b/i);
});

test("6. the person's menu holds their own pages and Setup, whose page leads to its own (ADR 0216)", { tag: "@core" }, async ({ page }) => {
  await page.setViewportSize(WIDE);
  await page.goto("/my-day");
  const box = await you(page);
  for (const name of MINE.coordinator) await expect(box.getByRole("link", { name, exact: true }), name).toBeVisible();
  await box.getByRole("link", { name: "School setup", exact: true }).click(); // one name for it everywhere (ADR 0321)
  await page.waitForURL((u) => u.pathname === "/setup");
  for (const [label, at] of [["Open Staff", "/setup/staff"], ["Open Classes", "/setup/classes"], ["Open Timetable rules", "/timetable/rules"], ["Open How it works", "/setup/how-it-works"]] as const) {
    await page.goto("/setup");
    await page.getByRole("main").getByRole("link", { name: label, exact: true }).click();
    await page.waitForURL((u) => u.pathname === at);
    await expect(page.locator("h1").first(), label).toBeVisible();
  }
});

test("7. a line is listed only when its page is on the branch (ADR 0171, item 4)", { tag: "@core" }, () => {
  const missing = LINES.flatMap((s) => s.pages.map((p) => p.href)).filter((h) => !existsSync(path.join(__dirname, "..", "app", "(app)", ...h.split("/").filter(Boolean), "page.tsx")));
  expect(missing).toEqual([]);
});

test("8. the lines are read from the person, never stored: no class to teach, none of its lines", async ({ browser }) => {
  const { context, page } = await asEducator(browser);
  try {
    // the educator teaches CLASS today; with none, its lines go and Leave and Claims stay, in the person's menu
    await teaches(sql, EDUCATOR.email, []);
    await page.goto("/money");
    expect(await sectionNames(rail(page))).toEqual([]);
    expect(await headings(page)).toEqual([]);
    const box = await you(page);
    for (const name of MINE.educator) await expect(box.getByRole("link", { name, exact: true }), name).toBeVisible();
  } finally {
    await teaches(sql, EDUCATOR.email, [CLASS]);
    await context.close();
  }
});

// Carried over from u105 (goals/uxn3-the-menu.yaml): every page of the menu leads on.
const PAGES = ["/my-day", "/children/assessments", "/setup/curriculum", "/setup/question-bank", "/timetable/rules"] as const;

test("9. no step of the week is a dead end: each page of the menu ends on a next step or opens one", async ({ page }) => {
  await page.setViewportSize(WIDE);
  for (const at of PAGES) {
    await page.goto(at);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const next = await page.locator("[data-ux=next]").count();
    expect(next + (await page.getByRole("main").getByRole("link").count()), `${at}: a way on`).toBeGreaterThan(0);
  }
  // What needs doing has no line of its own: it is Today's waiting list, and its old address answers 308 there
  await page.goto("/setup/needs-doing");
  await expect(page).toHaveURL(/\/my-day$/);
});
