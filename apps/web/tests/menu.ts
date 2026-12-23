import type { Locator, Page } from "@playwright/test";

/** The lines of the left rail (lib/menu.ts `railFor`, ADR 0171 amended by ADR 0216, ADR 0266, 19 Dec 2026: the console by role, and ADR 0293, 23 Dec 2026: Money and Staff), in order, as the
 *  test database's coordinator and an educator see them. A page that is a tab of another is never a line (Daycare and clubs, Claims to approve, Salaries: Money's; Leave and cover, 1:1s: Staff's;
 *  Parent questions, Notices, Staff chat: Messages'), and the person's own pages (Leave, Claims, Stock) are in the person's menu (`MINE`). School setup and Help sit in the rail's foot, not here. Events (ADR 0260's Work) shows while its pilot switch is open to the
 *  person: the test database opens it to coordinators, not to educators. */
export const SECTIONS = {
  coordinator: ["My day", "Events", "Messages", "Children", "Attendance", "Assessments", "Curriculum", "Timetable", "Families", "Money", "Staff"],
  educator: ["My day", "Messages", "Children", "Attendance", "Assessments", "Curriculum", "Timetable"],
} as const;

/** The phone's tab bar (lib/menu.ts `barOrder`, ADR 0266): My day, Children, Assessments and Messages lead, every other line follows under More. */
export const BAR = {
  coordinator: ["My day", "Children", "Assessments", "Messages", "Events", "Attendance", "Curriculum", "Timetable", "Families", "Money", "Staff"],
} as const;

/** The rail's headings in order (ADR 0266: by place, Today, Classes, Lessons, Office; Messages is a line of Today). */
export const GROUPS = { coordinator: ["Today", "Classes", "Lessons", "Office"], educator: ["Today", "Classes", "Lessons"] } as const;

/** The person's own pages, in the person's menu (ADR 0216). Stock is for a person who keeps a store (CP-82: a coordinator keeps every campus's). */
export const MINE = { coordinator: ["Leave", "Claims", "Stock"], educator: ["Leave", "Claims"] } as const;

/** Under this width the menu is the tab bar at the foot of the screen (components/frame/rail.tsx). */
const PHONE = 900;
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) <= PHONE;

/** The menu (components/frame/rail.tsx): the left rail from 901 px wide; under that, the tab bar at the foot. A spec reads
 *  or presses a page of the menu through this. */
export async function menu(page: Page): Promise<Locator> {
  return page.locator(isPhone(page) ? "nav[data-tabbar]" : "nav[data-rail]").first();
}

/** The person's menu (components/frame/person.tsx), opened: the account, Acting as, their own pages (Leave, Claims, Stock), Setup, Help and sign out. */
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
