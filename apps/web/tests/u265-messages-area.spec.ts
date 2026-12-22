/**
 * U265 — One Messages area (ADR 0265; design/wireframes/SO-messages.html). Content only, never layout:
 *   1 /messages sends an educator to Parent questions, whose tab row is Messages' (Parents lit) and whose class row says "You reply"
 *   2 search keeps the rows whose parent, child or words match and says so when none do; "You reply" keeps only the person's own
 *   3 the coordinator sees a class's question as "Class educators reply" and one with no class yet as their own, and the Notices
 *     tab beside Parents
 *   4 the hours reply deadlines count in are said in words to staff; nothing is promised to parents yet (ADR 0265 item 5)
 *   5 a search keeps itself when a question is opened and closed
 * Against the run's own Chatwoot (tests/fake-chatwoot.mjs) through the engine; rows from tests/desk-rows.ts and
 * tests/parent-desk-rows.ts; all made up.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { COORDINATOR, deskRows, EDUCATOR, freshChats, MINE, NOBODYS, signedIn } from "./desk-rows";
import { aDesk, forgetDesk, parentSignedIn, type DeskRows } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U265${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: DeskRows;

test.beforeAll(async () => {
  await deskRows(sql);
  d = await aDesk(sql, TAG);
});
test.beforeEach(async () => {
  await freshChats();
  // a ticket another spec left on these chats at level 3 or 4 has an owner role (ticket_level): back to level 2, owned by the class,
  // (or, with no class yet, by whoever reads every class)
  await sql`update ticket set level = 2 where conversation in (${MINE}, ${NOBODYS}) and state = 'open' and level > 2`;
  // and a type another spec sorted it into (a Concern is the coordinator's, ADR 0238) back to not sorted, so the class answers it
  await sql`update ticket set type_code = null where conversation in (${MINE}, ${NOBODYS}) and state = 'open' and type_code is not null`;
});
test.afterAll(async () => {
  await forgetDesk(sql, d);
  await sql.end();
});

const row = (page: import("@playwright/test").Page, who: string) => page.getByRole("row").filter({ hasText: who });

test("1. /messages opens Parent questions in Messages' tabs, and the educator's class row says You reply", async ({ browser }) => {
  const ctx = await signedIn(browser, EDUCATOR.email);
  const page = await ctx.newPage();
  await page.goto("/messages");
  await expect(page).toHaveURL(/\/children\/parents$/);
  await expect(page.getByRole("heading", { level: 1, name: "Parent questions" })).toBeVisible();
  const tabs = page.locator("[data-messages-tabs]");
  await expect(tabs.getByRole("link", { name: /^Parents/ })).toHaveAttribute("aria-current", "page");
  await expect(row(page, "Finn Fox's mother")).toContainText("You reply");
  await ctx.close();
});

test("2. search narrows the list and says when nothing matches; You reply keeps the person's own", async ({ browser }) => {
  const ctx = await signedIn(browser, EDUCATOR.email);
  const page = await ctx.newPage();
  await page.goto("/children/parents?show=all&q=Finn");
  await expect(row(page, "Finn Fox's mother")).toHaveCount(1);
  await page.goto("/children/parents?show=all&q=zzqx-nobody");
  await expect(row(page, "Finn Fox's mother")).toHaveCount(0);
  await expect(page.getByText("No parent question matches")).toBeVisible();
  await page.goto("/children/parents?show=all&who=me");
  await expect(row(page, "Finn Fox's mother")).toHaveCount(1);
  await ctx.close();
});

test("3. the coordinator reads who replies, and has the Notices tab beside Parents", async ({ browser }) => {
  const ctx = await signedIn(browser, COORDINATOR.email);
  const page = await ctx.newPage();
  await page.goto("/children/parents?show=all");
  await expect(row(page, "Will Finn need to make up the")).toContainText("Class educators reply");
  await expect(row(page, "The fee receipt never came")).toContainText("You reply"); // no class yet: the coordinator puts it in one
  await page.goto("/children/parents?show=all&who=me");
  await expect(row(page, "Will Finn need to make up the")).toHaveCount(0);
  await expect(row(page, "The fee receipt never came")).toHaveCount(1);
  const tabs = page.locator("[data-messages-tabs]");
  await expect(tabs.getByRole("link", { name: "Notices" })).toBeVisible();
  await tabs.getByRole("link", { name: "Notices" }).click();
  await expect(page).toHaveURL(/\/notices$/);
  await expect(page.locator("[data-messages-tabs]").getByRole("link", { name: "Notices" })).toHaveAttribute("aria-current", "page");
  await ctx.close();
});

test("4. the hours are said in words to staff, and not promised to the parent", async ({ browser }) => {
  const staff = await signedIn(browser, EDUCATOR.email);
  const page = await staff.newPage();
  await page.goto("/children/parents");
  await expect(page.locator("[data-quiet-hours]")).toContainText("school hours");
  await expect(page.locator("[data-quiet-hours]")).toContainText("Monday to Friday");
  await staff.close();
  const parent = await parentSignedIn(browser, d.mother, d.phone);
  const p = await parent.newPage();
  await p.goto("/parent/messages");
  await expect(p.getByRole("heading", { level: 1, name: "Messages" })).toBeVisible();
  await expect(p.locator("[data-quiet-hours]")).toHaveCount(0);
  await parent.close();
});

test("5. a search and the You reply tag stay when a question is opened and closed", async ({ browser }) => {
  const ctx = await signedIn(browser, EDUCATOR.email);
  const page = await ctx.newPage();
  await page.goto("/children/parents?show=all&q=Finn&who=me");
  await row(page, "Finn Fox's mother").getByRole("link").first().click();
  await expect(page).toHaveURL(/[?&]t=/);
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  await expect(page).toHaveURL(/q=Finn/);
  await expect(page).toHaveURL(/who=me/);
  await ctx.close();
});
