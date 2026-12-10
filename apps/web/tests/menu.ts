import type { Locator, Page } from "@playwright/test";

/** The lines of the left rail (lib/menu.ts, ADR 0171), in order (Daycare and clubs and Receipts are Fees' tabs, not lines: 10 Dec 2026), as the test database's coordinator and an educator see them. A line is listed once its
 *  page is on this branch. Stock is for a person who keeps a store (CP-82: a coordinator keeps every
 *  campus's, an educator none); Office lines are for the office (`my_reach('staff') = 'all'`). School setup and Help sit in the rail's foot, not here. */
export const SECTIONS = {
  coordinator: ["My day", "Parent tickets", "Attendance", "Timetable", "Children", "Assessments", "Curriculum", "Fees", "Families", "Notices", "Leave", "Claims", "Stock"],
  educator: ["My day", "Parent tickets", "Attendance", "Timetable", "Children", "Assessments", "Curriculum", "Leave", "Claims"],
} as const;

/** The rail's group headings in order, for the coordinator ("Staff") and for anyone else ("Me"). */
export const GROUPS = { coordinator: ["Today", "Teaching", "Office", "Staff"], educator: ["Today", "Teaching", "Me"] } as const;

/** Under this width the menu is the tab bar at the foot of the screen (components/frame/rail.tsx). */
const PHONE = 900;
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) <= PHONE;

/** The menu (components/frame/rail.tsx): the left rail from 901 px wide; under that, the tab bar at the foot. A spec reads
 *  or presses a page of the menu through this. */
export async function menu(page: Page): Promise<Locator> {
  return page.locator(isPhone(page) ? "nav[data-tabbar]" : "nav[data-rail]").first();
}

/** The person's menu (components/frame/person.tsx), opened: the account, Acting as, Setup and its four, help and sign out. */
export async function you(page: Page): Promise<Locator> {
  const box = page.locator("[data-bar]").first().locator("#person-menu");
  if (!(await box.isVisible())) await page.locator("[data-bar]").first().getByRole("button", { name: /: account$/ }).click();
  return box;
}

/** The section names of a menu, in order, as written. */
export const sectionNames = (nav: Locator) => nav.locator("[data-section-label]").allTextContents();

/** The section lit (the walk's own: lib/menu.ts, components/frame/walk.tsx), by its words. */
export const litSection = (page: Page) =>
  page.locator(`${isPhone(page) ? "nav[data-tabbar]" : "nav[data-rail]"} [data-section-group][data-lit] [data-section-label]`).first();
