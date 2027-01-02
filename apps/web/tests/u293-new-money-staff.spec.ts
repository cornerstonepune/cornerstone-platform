/**
 * U293 — the simpler menu (ADR 0293; Nimish, 23 Dec 2026: "the best platforms ... were such where there was no training required"). Checks, never layout:
 *   1 New, at the top of every page, opens the form that does each everyday thing, open; closing it leaves New ready to open it again
 *   2 New, Note about a child: any child the person may write about, from any page; the note is kept on that child
 *   3 an educator is offered only what their roles open, and finds Documents in the foot of the menu
 *   4 Money, and Daycare, clubs, bus, are one line each, their pages one row of tabs; Staff is a part of School setup; staff leave and cover a tab of Attendance (ADR 0321)
 *   5 a person who holds one page of Money reads that page's name on the menu, and it opens there (lib/menu.ts, pure)
 * Its own class, educator, owner; what it wrote is taken out after.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import postgres from "postgres";
import { newFor, railFor } from "../lib/menu";
import { FAKE_STAFF } from "./fake-names";
import { sessionFor } from "./inventory-fixtures";
import { aClass, aPerson, forgetPerson, teaches } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "U293-A";
const WORDS = "U293 shared the counters without being asked.";
const EDUCATOR = { email: "u293-educator@cornerstone.test", name: FAKE_STAFF[2], role: "educator", classes: [SECTION], subjects: [] };
const OWNER = { email: "u293-owner@cornerstone.test", name: FAKE_STAFF[3], role: "owner", classes: [], subjects: [] };
let child = "";

const as = async (browser: Browser, email: string) => {
  const context = await browser.newContext({ baseURL: "http://localhost:3100" });
  await context.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return context.newPage();
};
const things = async (page: Page) => {
  await page.locator("[data-bar]").getByRole("button", { name: "New", exact: true }).click();
  return page.getByRole("navigation", { name: "New", exact: true });
};
const start = async (page: Page, name: string) => (await things(page)).getByRole("link", { name, exact: true }).click();

test.beforeAll(async () => {
  child = (await aClass(sql, SECTION, "G2", ["Tara", "Uday"])).Tara;
  await aPerson(sql, EDUCATOR);
  await teaches(sql, EDUCATOR.email, [SECTION]);
  const { id } = await aPerson(sql, OWNER);
  // the owner holds the role by a grant, as Roles and access gives it: the office lines ask for the whole school's staff reach
  await sql`insert into staff_role_grant (tenant_id, staff_id, role_code, valid_from, granted_by)
            select tenant_id, id, 'owner', current_date - 1, 'u293' from staff s
            where s.id = ${id} and not exists (select from staff_role_grant g where g.staff_id = s.id and g.role_code = 'owner' and g.valid_to is null)`;
});
test.afterAll(async () => {
  await sql.begin(async (tx) => {
    await tx`set local session_replication_role = replica`; // a note is never removed by a person: the test takes its own out past the guard
    await tx`delete from pii.observation where child_id = ${child}`;
  });
  await forgetPerson(sql, OWNER.email);
  await sql.end();
});

test("1. New opens each everyday thing's own form, open", async ({ page }) => {
  await page.goto("/children");
  await start(page, "Job for someone");
  await expect(page.getByRole("dialog", { name: "Add a job" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Add a job" })).toBeHidden();
  await expect(page).not.toHaveURL(/new=/);
  await start(page, "Job for someone");
  await expect(page.getByRole("dialog", { name: "Add a job" }), "again, from the same page").toBeVisible();
  await page.keyboard.press("Escape");
  await start(page, "Message to staff");
  await expect(page.getByRole("dialog", { name: "New chat" })).toBeVisible();
  await page.keyboard.press("Escape");
  await start(page, "Event");
  await expect(page.getByRole("dialog", { name: "New event" })).toBeVisible();
  await page.keyboard.press("Escape");
  await start(page, "Assessment");
  await expect(page.getByText("What prints at the top of the paper")).toBeVisible();
  for (const [name, at] of [["Notice to parents", "/notices"], ["Payment from a parent", "/fees"], ["Expense claim", "/money/new"], ["Leave", "/staff/leave"], ["Answer sheets to upload", "/children/assessments/upload"]] as const) {
    await start(page, name);
    await page.waitForURL((u) => u.pathname === at);
  }
  // the same on a phone
  await page.setViewportSize({ width: 390, height: 760 });
  await start(page, "Leave");
  await page.waitForURL((u) => u.pathname === "/staff/leave");
});

test("2. a note about a child, from anywhere, is kept on the child's page", async ({ browser }) => {
  const page = await as(browser, EDUCATOR.email);
  await page.goto("/timetable");
  await start(page, "Note about a child");
  await expect(page.getByRole("heading", { level: 1, name: "Note about a child" })).toBeVisible();
  const form = page.getByRole("form", { name: "Note about a child" });
  await expect(form.locator("select[name=child] option")).toHaveCount(3); // Choose, and the two of her class
  await form.locator("select[name=child]").selectOption(child);
  await form.locator("select[name=area]").selectOption({ index: 1 });
  await form.getByRole("radio").first().check();
  await form.locator("textarea[name=words]").fill(WORDS);
  await form.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByRole("status").getByRole("link", { name: /^Tara/ })).toHaveAttribute("href", new RegExp(child));
  expect(await sql`select 1 from pii.observation where child_id = ${child} and words = ${WORDS}`).toHaveLength(1);
  await expect(form.locator("select[name=child]"), "ready for the next child").toHaveValue("");
  await page.context().close();
});

test("3. an educator is offered what their roles open, and finds Documents in the menu's foot", async ({ browser }) => {
  const page = await as(browser, EDUCATOR.email);
  await page.goto("/my-day");
  const nav = await things(page);
  for (const name of ["Note about a child", "Assessment", "Expense claim", "Leave"]) await expect(nav.getByRole("link", { name, exact: true }), name).toBeVisible();
  for (const name of ["Payment from a parent", "Notice to parents", "Event"]) await expect(nav.getByRole("link", { name, exact: true }), name).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.locator("nav[data-rail] [data-rail-foot]").getByRole("link", { name: "Documents" }).click();
  await page.waitForURL((u) => u.pathname === "/setup/documents");
  await page.goto("/staff/leave");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  for (const name of ["Staff", "Attendance tabs"]) await expect(page.getByRole("navigation", { name, exact: true }), "their own leave: no office tabs").toHaveCount(0);
  await page.context().close();
});

test("4. Money, and Daycare, clubs, bus, are one line each; Staff is in School setup, staff leave in Attendance", async ({ page, browser }) => {
  const owner = await as(browser, OWNER.email);
  await owner.goto("/my-day");
  await owner.locator("nav[data-rail]").getByRole("link", { name: "Money", exact: true }).click();
  const money = owner.getByRole("navigation", { name: "Money", exact: true });
  await expect(money.getByRole("link")).toHaveText(["Money in", "Money out", "Profit and loss", "Bank", "Reports"]);
  for (const [tab, at] of [["Money out", "/setup/finance/out"], ["Profit and loss", "/setup/finance/profit"], ["Bank", "/fees/bank"], ["Reports", "/setup/finance/gst"], ["Money in", "/fees"]] as const) {
    await money.getByRole("link", { name: tab, exact: true }).click();
    await owner.waitForURL((u) => u.pathname === at);
    await expect(money.locator("[aria-current=page]"), at).toHaveText(tab);
    await expect(owner.locator("nav[data-rail] a[aria-current=page]"), at).toHaveAccessibleName(/^Money/);
  }
  // a tab's own pages are a second row under it, and stay there on each of them (ADR 0322)
  await money.getByRole("link", { name: "Money out", exact: true }).click();
  const out = owner.getByRole("navigation", { name: "Money out", exact: true });
  for (const [page, at] of [["Salaries and pay", "/setup/finance/pay"], ["Bills and rent", "/setup/finance/bills"], ["Claims to approve", "/money/approve"], ["Claims to pay", "/money/pay"]] as const) {
    await out.getByRole("link", { name: page, exact: true }).click();
    await owner.waitForURL((u) => u.pathname === at);
    await expect(out.locator("[aria-current=page]"), at).toHaveText(page);
    await expect(money.locator("[aria-current=page]"), at).toHaveText("Money out");
  }
  await owner.context().close();
  // the coordinator keeps fees and holds no finance: no claims to approve, no salaries; their own claims carry no Money tabs
  await page.goto("/fees");
  await expect(page.getByRole("navigation", { name: "Money", exact: true }).getByRole("link")).toHaveText(["Money in", "Bank"]);
  await expect(page.getByRole("navigation", { name: "Money in", exact: true }).getByRole("link"), "the register is a founder's").toHaveText(["Fees", "By grade"]);
  // who stays after school and who rides the bus is a line of the school day, with no tab of Money over it
  await page.locator("nav[data-rail]").getByRole("link", { name: "Daycare, clubs, bus", exact: true }).click();
  await page.waitForURL((u) => u.pathname === "/fees/care");
  await expect(page.getByRole("navigation", { name: "Money", exact: true })).toHaveCount(0);
  // one list, with no tabs of its own (ADR 0338); the bus's old address opens it on the bus
  await expect(page.getByRole("navigation", { name: "Daycare, clubs, bus", exact: true })).toHaveCount(0);
  await page.goto("/fees/transport");
  await page.waitForURL((u) => u.pathname === "/fees/care" && u.searchParams.get("show") === "bus");
  await page.goto("/money");
  await expect(page.getByRole("navigation", { name: "Money", exact: true })).toHaveCount(0);
  // where a newcomer looks for what is running out: School setup has a door to Stock, and the Catalogue a link; Stock stays the one page
  for (const [from, name] of [["/setup", "Open Stock"], ["/setup/catalogue", "What is running out"]] as const) {
    await page.goto(from);
    await page.getByRole("link", { name }).click();
    await page.waitForURL((u) => u.pathname === "/stock");
  }
  await page.locator("nav[data-rail]").getByRole("link", { name: "School setup", exact: true }).click();
  await page.getByRole("main").getByRole("link", { name: "Open Staff", exact: true }).click();
  await page.waitForURL((u) => u.pathname === "/setup/staff");
  const staff = page.getByRole("navigation", { name: "Staff", exact: true });
  for (const [tab, at] of [["1:1s", "/staff/one-to-one"], ["People", "/setup/staff"]] as const) {
    await staff.getByRole("link", { name: tab }).click();
    await page.waitForURL((u) => u.pathname === at);
    await expect(staff.locator("[aria-current=page]"), at).toHaveText(tab);
  }
  await page.locator("nav[data-rail]").getByRole("link", { name: "Attendance", exact: true }).click();
  await page.getByRole("navigation", { name: "Attendance tabs" }).getByRole("link", { name: "Staff leave and cover" }).click();
  await page.waitForURL((u) => u.pathname === "/staff/leave");
  await expect(page.getByRole("navigation", { name: "Attendance tabs" }).locator("[aria-current=page]")).toHaveText("Staff leave and cover");
});

test("5. a person who holds one page of Money reads its own name, and it opens there", () => {
  const line = (rights: string[]) => railFor({ rights, office: true }).map((l) => [l.label, l.pages[0].href]);
  expect(line(["care", "money", "leave"])).toEqual([["Daycare, clubs, bus", "/fees/care"]]);
  expect(line(["fees", "care"])).toEqual([["Daycare, clubs, bus", "/fees/care"], ["Money", "/fees"]]);
  expect(line(["receipts"]), "a receipt opens on its family's page, not from a list of its own (ADR 0337)").toEqual([]);
  expect(newFor({ rights: ["fees"], office: false }).map((n) => n.key), "a payment is the office's").toEqual([]);
  expect(newFor({ rights: ["fees", "money"], office: true }).map((n) => n.key)).toEqual(["payment", "claim"]);
});
