/**
 * U236 — What waits on me shows everywhere (ADR 0236, Nimish 15 Dec 2026: "how will a teacher even know a ticket has come"). Content only:
 *   1 an educator's bell, Parents menu line and Tickets tab count the unanswered open tickets of the class they teach, red when one is late;
 *     the bell lists them late first and each opens its ticket
 *   2 an answered or closed ticket, or another class's, is not counted
 *   3 a role without the parent tickets right has no bell and no count
 *   4 a ticket's class is said with the grade's name, never its code
 * The tickets are written straight into the copy, one class of their own (U236A) and one nobody of the spec teaches (U236B).
 * Every name is made up (tests/fake-names.ts).
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { signedIn } from "./desk-rows";
import { classWords, gradeOfLabel } from "../lib/ticket-words";
import { aClass, aPerson } from "./rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const EDUCATOR = { email: "u236-educator@cornerstone.test", name: "Asha Almond", role: "educator", classes: ["U236A"], subjects: ["NUM"] };
const OFFICE = { email: "u236-office@cornerstone.test", name: "Dev Date", role: "office", classes: [] as string[], subjects: [] as string[] };

// conversation, class label, due in minutes from now (negative = late), answered, closed
const SEEDS: [number, string, number, boolean, boolean][] = [
  [9361, "class-k2-u236a", -30, false, false], // late
  [9362, "class-k2-u236a", 300, false, false], // waiting, not late
  [9363, "class-k2-u236a", 300, true, false], // answered: not waiting
  [9364, "class-k2-u236a", -30, false, true], // closed
  [9365, "class-k2-u236b", -30, false, false], // another class
];
const ids: Record<number, string> = {};

test.beforeAll(async () => {
  await aClass(sql, "U236A", "K2", ["Finn"]);
  await aClass(sql, "U236B", "K2", ["Gus"]);
  for (const p of [EDUCATOR, OFFICE]) await aPerson(sql, p);
  const [{ id: t }] = await sql<{ id: string }[]>`select id::text from tenant limit 1`;
  for (const [conv, label, dueIn, answered, closed] of SEEDS) {
    const state = closed ? "resolved" : "open";
    const replied = answered ? sql`now() - interval '1 hour'` : null;
    const resolved = closed ? sql`now()` : null;
    const due = sql`now() + make_interval(mins => ${dueIn})`;
    // set to exactly this each run (a ticket's story lines are never deleted, so the row is kept and reset)
    const [had] = await sql<{ id: string }[]>`select id::text from ticket where tenant_id = ${t} and conversation = ${conv}`;
    let id = had?.id;
    if (id) {
      await sql`update ticket set class_label = ${label}, type_code = 'absence', level = 2, state = ${state}, opened_at = now() - interval '1 day',
                reply_due = ${due}, replied_at = ${replied}, resolved_at = ${resolved} where id = ${id}`;
    } else {
      [{ id }] = await sql<{ id: string }[]>`
        insert into ticket (tenant_id, source, conversation, class_label, type_code, level, state, opened_at, reply_due, replied_at, resolved_at)
        values (${t}, 'whatsapp', ${conv}, ${label}, 'absence', 2, ${state}, now() - interval '1 day', ${due}, ${replied}, ${resolved})
        returning id::text`;
    }
    ids[conv] = id;
  }
});
test.afterAll(async () => {
  await sql.end();
});

test("1. the educator's bell, menu line and Tickets tab count what waits on them, red when late @core", async ({ browser }) => {
  const context = await signedIn(browser, EDUCATOR.email);
  const page = await context.newPage();
  await page.goto("/children/parents/dashboard");
  const bell = page.locator("[data-ticket-bell]");
  await expect(bell.locator("[data-bell-count]")).toHaveAttribute("data-bell-count", "2");
  await expect(bell.locator("[data-bell-count]")).toHaveAttribute("data-late", "");
  await expect(bell.getByRole("button")).toContainText("2 parents waiting on you, 1 late");
  await expect(page.locator("[data-testid=tickets-waiting]:visible").first()).toHaveAttribute("data-n", "2");
  await expect(page.locator("[data-messages-tabs]").getByRole("link", { name: /^Parents/ }).locator("[data-count]")).toHaveAttribute("data-count", "2"); // ADR 0265: the Parents tab of Messages
  await bell.getByRole("button").click();
  const rows = bell.locator("[data-bell-ticket]");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toHaveAttribute("data-bell-ticket", ids[9361]); // late first
  await expect(rows.first()).toContainText("Late");
  await expect(rows.first()).toContainText("Absence / leave · K2 U236A");
  await expect(rows.nth(1)).toContainText("Level 2");
  await rows.first().click();
  await expect(page).toHaveURL(new RegExp(`/children/parents\\?t=${ids[9361]}`));
  await context.close();
});

test("3. a role without the parent tickets right has no bell and no count @core", async ({ browser }) => {
  const context = await signedIn(browser, OFFICE.email);
  const page = await context.newPage();
  await page.goto("/setup/families");
  await expect(page.locator("[data-ticket-bell]")).toHaveCount(0);
  await expect(page.locator("[data-testid=tickets-waiting]")).toHaveCount(0);
  await context.close();
});

test("4. a ticket's class is said with the grade's name, never its code", () => {
  expect(["class-g2-gurukul", "class-grade-2-a", "class-g10-b", "class-n-neev", "class-k2-u236a", null].map(classWords)).toEqual(["Grade 2 Gurukul", "Grade 2 A", "Grade 10 B", "Nursery Neev", "K2 U236A", "Office"]);
  expect(["class-g2-gurukul", "class-grade-2-a", "class-n-neev", "class-k2-f"].map(gradeOfLabel)).toEqual(["G2", "G2", "N", "K2"]);
});
