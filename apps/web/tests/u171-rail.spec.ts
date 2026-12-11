/**
 * U171 — the menu is a left rail grouped by job (ADR 0171, Nimish 8 Dec 2026; supersedes u105's top bar, CP-66).
 * Drawing: design/wireframes/SO-menu.html, shortened by ADR 0216 (design/wireframes/SO-short-menu.html, 11 Dec 2026): a rail at the left holds the
 * logo, the groups (Teaching, Office; the person's own Leave, Claims and Stock are in the person's menu), each line an icon and a name, and School setup and Help at its foot; the bar keeps search and the person's menu. From 901 px it is a strip by default, each icon with its
 * name under it, so the page has its width; a toggle at its foot (and the "[" key) widens it to the labelled menu, pushing the page over, and the choice
 * is kept. It never opens a second menu over the page on hover (Nimish, 10 Dec 2026: "its like one appears above the other"; "shows icons when
 * collapsed so that the content has proper page space"). Under 901 px it is a tab bar of at most five (four lines and More).
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import postgres from "postgres";
import { createHmac } from "node:crypto";
import { aClass, aPerson } from "./rows";
import { GROUPS, menu, MINE, SECTIONS, sectionNames, you } from "./menu";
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

test("1. at 1440 the rail is a strip of named icons at the left, outside the bar, and its toggle widens it to the groups and names, kept", { tag: "@core" }, async ({ page }) => {
  await page.setViewportSize(WIDE);
  await page.goto("/my-day");
  const nav = rail(page);
  await expect(nav).toBeVisible();
  await expect(page.locator("header[data-bar] nav[data-rail]"), "the menu is not in the bar").toHaveCount(0);
  await expect(page.locator("nav[data-topnav]")).toHaveCount(0);
  await expect(page.locator("nav[data-tabbar]")).toBeHidden();
  expect(await headings(page)).toEqual([...GROUPS.coordinator]);
  expect(await sectionNames(nav)).toEqual([...SECTIONS.coordinator]);
  // folded by default: each icon carries its short name, the full labels and headings wait for the toggle; hovering opens nothing
  const myDay = nav.getByRole("link", { name: /^My day/ });
  await expect(nav.locator("[data-brand-mark]")).toBeVisible();
  await expect(myDay.locator(".rail-name")).toBeVisible();
  await expect(myDay.locator("[data-section-label]")).toBeHidden();
  await myDay.hover();
  await expect(myDay.locator("[data-section-label]"), "hover opens nothing").toBeHidden();
  // the toggle widens it: groups and names; it stays widened on the next page
  const toggle = nav.locator("[data-rail-toggle]");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(myDay.locator("[data-section-label]")).toBeVisible();
  await expect(nav.locator("[data-rail-heading]").first()).toBeVisible();
  await page.goto("/children");
  await expect(rail(page).locator("[data-rail-toggle]"), "the choice is kept").toHaveAttribute("aria-expanded", "true");
  await expect(rail(page).getByRole("link", { name: /^My day/ }).locator("[data-section-label]")).toBeVisible();
  // "[" folds it again
  await page.keyboard.press("[");
  await expect(rail(page).locator("[data-rail-toggle]")).toHaveAttribute("aria-expanded", "false");
  await expect(rail(page).getByRole("link", { name: /^My day/ }).locator("[data-section-label]")).toBeHidden();
  // the foot: School setup for the coordinator, and Help
  await expect(nav.locator("[data-rail-foot]").getByRole("link", { name: "School setup" })).toBeVisible();
  await expect(nav.locator("[data-rail-foot]").getByRole("link", { name: "Help" })).toBeVisible();
});

test("2. an educator who teaches sees Teaching, and no Office; their Leave and Claims are in the person's menu", { tag: "@core" }, async ({ browser }) => {
  const { context, page } = await asEducator(browser);
  try {
    await page.goto("/my-day");
    expect(await headings(page)).toEqual([...GROUPS.educator]);
    expect(await sectionNames(rail(page))).toEqual([...SECTIONS.educator]);
    for (const name of ["Fees", "Daycare and clubs", "Families", "Stock", "Leave", "Claims"]) await expect(rail(page).getByRole("link", { name }), name).toHaveCount(0);
    const box = await you(page);
    for (const name of MINE.educator) await expect(box.getByRole("link", { name, exact: true }), name).toBeVisible();
    await expect(rail(page).locator("[data-rail-group=office]")).toHaveCount(0);
    await expect(rail(page).locator("[data-rail-foot]").getByRole("link", { name: "School setup" })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("3. the line you are on is marked at 1440 and at 1000 (a strip, each icon named under it, never opening on hover)", { tag: "@core" }, async ({ page }) => {
  for (const vp of [WIDE, NARROW])
    for (const [at, label] of [["/fees", "Fees"], ["/fees/care", "Fees"], ["/children", "Children"], ["/children/parents", "Parents"], ["/attendance", "Attendance"], ["/children/register", "Attendance"], ["/fees/receipts", "Fees"], ["/notices", "Parents"], ["/setup/curriculum", "Curriculum"], ["/setup/families", "Parents"]] as const) {
      await page.setViewportSize(vp);
      await page.goto(at);
      const on = rail(page).locator("a[aria-current=page]");
      await expect(on, `${at} at ${vp.width}`).toHaveCount(1);
      await expect(on, `${at} at ${vp.width}`).toHaveAccessibleName(new RegExp(`^${label}`));
      await expect(rail(page).locator("[data-section-group][data-lit]"), `${at} at ${vp.width}`).toHaveCount(1);
    }
  // the person's own pages light no line of the rail: they are the person's menu's
  for (const at of ["/staff/leave", "/money"]) {
    await page.goto(at);
    await expect(rail(page).locator("a[aria-current=page]"), at).toHaveCount(0);
  }
  // 1000: the same strip, each icon with its short name under it; the pointer and the keyboard focus open nothing over the page
  await page.setViewportSize(NARROW);
  await page.goto("/fees");
  const fees = rail(page).getByRole("link", { name: /^Fees/ });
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
  expect(names.slice(0, 4)).toEqual(SECTIONS.coordinator.slice(0, 4));
  await bar.getByRole("button", { name: "More" }).click();
  const sheet = page.locator("[data-tabbar-sheet]");
  await expect(sheet).toBeVisible();
  const rest = await sheet.locator("[data-section-label]").allTextContents();
  expect([...names.slice(0, 4), ...rest]).toEqual([...SECTIONS.coordinator]);
  expect(await sheet.locator("[data-rail-heading]").allTextContents()).toEqual(["Teaching", "Office"]);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await bar.getByRole("button", { name: "More" }).click();
  await sheet.getByRole("link", { name: /^Fees/ }).click();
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
  await box.getByRole("link", { name: "Setup", exact: true }).click();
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

test("8. the groups are read from the person, never stored: no teaching, no Teaching", async ({ browser }) => {
  const { context, page } = await asEducator(browser);
  try {
    // the educator teaches CLASS today; with none, Teaching goes and Leave and Claims stay, in the person's menu
    await sql`update staff set classes = '{}'::text[] where id in (select staff_id from pii.staff where email = ${EDUCATOR.email})`;
    await page.goto("/money");
    expect(await sectionNames(rail(page))).toEqual([]);
    expect(await headings(page)).toEqual([]);
    const box = await you(page);
    for (const name of MINE.educator) await expect(box.getByRole("link", { name, exact: true }), name).toBeVisible();
  } finally {
    await sql`update staff set classes = ${[CLASS]}::text[] where id in (select staff_id from pii.staff where email = ${EDUCATOR.email})`;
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
