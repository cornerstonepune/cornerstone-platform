/**
 * U233 — Parent tickets: how we're doing (ADR 0233; design/wireframes/SO-ticket-dashboard.html, /children/parents/dashboard). Content only, never layout:
 *   1 Group by type: the counts, the medians and the deadlines missed of a class's tickets are what the made-up tickets give, in the
 *     school's words ("1 h 05 min", "2 h"); red marks only late now above zero and missed at 15% or more
 *   2 switching to Group by class changes the rows (the coordinator reads every class, the period tags keep the group)
 *   3 an educator sees only the class they teach, the stat row included
 *   4 a role without the parent tickets right is refused
 *   5 "Late only" keeps the rows with a late ticket, and the Tickets and How we're doing tabs sit side by side
 * The tickets are written straight into the copy, one class of their own (U233A, taught by the spec's educator; U233B, taught by nobody of
 * it), with their times set exactly from now. Every name and word is made up (tests/fake-names.ts).
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { signedIn } from "./desk-rows";
import { aClass, aPerson } from "./rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const A = "U233A";
const B = "U233B";
const EDUCATOR = { email: "u233-educator@cornerstone.test", name: "Asha Almond", role: "educator", classes: [A], subjects: ["NUM"] };
const COORDINATOR = { email: "u233-coordinator@cornerstone.test", name: "Chetan Clove", role: "coordinator", classes: [] as string[] };
const OFFICE = { email: "u233-office@cornerstone.test", name: "Dev Date", role: "office", classes: [] as string[], subjects: [] as string[] };
const DAY = 1440;
const ASHA = "Asha (K2 U233A educator)";
const BEN = "Ben (K2 U233B educator)";

type Seed = { conv: number; label: string; type: string; age: number; replied?: number; due: number; resolved?: number; actor?: string };
const SEEDS: Seed[] = [
  { conv: 9331, label: "class-k2-u233a", type: "pickup", age: 2 * DAY, replied: 60, due: 600, resolved: 305, actor: ASHA },
  { conv: 9332, label: "class-k2-u233a", type: "pickup", age: 3 * DAY, replied: 180, due: 120, actor: ASHA }, // answered after its deadline
  { conv: 9333, label: "class-k2-u233a", type: "absence", age: DAY, due: DAY - 60 }, // unanswered, due an hour ago: late
  { conv: 9334, label: "class-k2-u233b", type: "absence", age: 4 * DAY, replied: 30, due: 600, resolved: 90, actor: BEN },
];

/** One made-up ticket, set to exactly this (a second run starts from it again; a story line is only ever added). */
async function seed(t: string, s: Seed) {
  const at = (m: number) => sql`now() - make_interval(mins => ${s.age}) + make_interval(mins => ${m})`;
  const opened = sql`now() - make_interval(mins => ${s.age})`;
  const [had] = await sql<{ id: string }[]>`select id::text from ticket where tenant_id = ${t} and conversation = ${s.conv}`;
  const state = s.resolved != null ? "resolved" : "open";
  const replied = s.replied != null ? at(s.replied) : null;
  const resolved = s.resolved != null ? at(s.resolved) : null;
  let id = had?.id;
  if (id) {
    await sql`update ticket set class_label = ${s.label}, type_code = ${s.type}, level = 2, state = ${state}, opened_at = ${opened}, reply_due = ${at(s.due)}, replied_at = ${replied}, resolved_at = ${resolved} where id = ${id}`;
  } else {
    [{ id }] = await sql<{ id: string }[]>`
      insert into ticket (tenant_id, source, conversation, class_label, type_code, level, state, opened_at, reply_due, replied_at, resolved_at)
      values (${t}, 'whatsapp', ${s.conv}, ${s.label}, ${s.type}, 2, ${state}, ${opened}, ${at(s.due)}, ${replied}, ${resolved}) returning id::text`;
    await sql`insert into ticket_event (tenant_id, ticket_id, kind, actor, level) values (${t}, ${id}, 'opened', 'engine', 2)`;
    // stamped at the reply's own time, as the engine stamps it: the first reply is read from this line
    if (s.replied != null) await sql`insert into ticket_event (tenant_id, ticket_id, kind, actor, at) values (${t}, ${id}, 'replied', ${s.actor!}, ${at(s.replied)})`;
  }
}

test.beforeAll(async () => {
  await aClass(sql, A, "K2", ["Finn"]);
  await aClass(sql, B, "K2", ["Gus"]);
  for (const p of [EDUCATOR, COORDINATOR, OFFICE]) await aPerson(sql, p);
  const [{ id }] = await sql<{ id: string }[]>`select id::text from tenant limit 1`;
  for (const s of SEEDS) await seed(id, s);
});
test.afterAll(async () => {
  await sql.end();
});

const row = (page: import("@playwright/test").Page, text: string | RegExp) => page.getByRole("row").filter({ hasText: text });

test("1. Group by type: counts, medians and missed deadlines, in the school's words @core", async ({ browser }) => {
  const context = await signedIn(browser, EDUCATOR.email); // the educator sees exactly their own class's tickets
  const page = await context.newPage();
  await page.goto("/children/parents/dashboard");
  await expect(page.getByRole("heading", { level: 1, name: "Parent tickets: how we're doing" })).toBeVisible();
  const transport = row(page, /^Late, early/);
  // tickets, open now, late now, median first reply (60 and 180 min), median time to resolve (305 min, written "5 h 05 min"), missed, reopened
  await expect(transport.getByRole("cell")).toHaveText(["Late, early or changed pickup", "2", "1", "0", "2 h", "5 h 05 min", "50%", "0", ""]);
  await expect(transport.locator("[data-missed=high]")).toHaveText("50%");
  const absence = row(page, /^Absence/);
  await expect(absence.getByRole("cell")).toHaveText(["Absence / leave", "1", "1", "1", "—", "—", "100%", "0", ""]);
  await expect(absence.locator("[data-late-now]")).toHaveAttribute("data-late-now", "1");
  expect(await transport.locator("svg[data-spark]").count()).toBe(1);
  // a row's line is its last 8 weeks, oldest first; its label says them
  await expect(transport.locator("svg[data-spark]")).toHaveAttribute("aria-label", /tickets a week for the last 8 weeks, (\d, ){7}\d$/);
  // the stat row: three tickets in 30 days; replied on time: 1 of 3 with a deadline answered in time (A1), so 33%; median first reply 2 h
  await expect(page.locator("[data-stat=tickets]")).toContainText("3");
  await expect(page.locator("[data-stat=tickets]")).toContainText("tickets in 30 days");
  await expect(page.locator("[data-stat=on-time]")).toContainText("33%");
  await expect(page.locator("[data-stat=first-reply]")).toContainText("2 h");
  await context.close();
});

test("2. switching to Group by class changes the rows and keeps the period @core", async ({ browser }) => {
  const context = await signedIn(browser, COORDINATOR.email);
  const page = await context.newPage();
  await page.goto("/children/parents/dashboard?period=7");
  await expect(row(page, /^Late, early/)).toHaveCount(1);
  await page.locator("[data-segments=by]").getByRole("link", { name: "Class" }).click();
  await expect(page).toHaveURL(/by=class/);
  await expect(page).toHaveURL(/period=7/);
  await expect(page.getByRole("columnheader", { name: "Class" })).toBeVisible();
  await expect(row(page, /^Late, early/)).toHaveCount(0);
  await expect(row(page, /^K2 U233A/).getByRole("cell")).toHaveText(["K2 U233A", "3", "2", "1", "2 h", "5 h 05 min", "67%", "0", ""]);
  await expect(row(page, /^K2 U233B/).getByRole("cell")).toHaveText(["K2 U233B", "1", "0", "0", "30 min", "1 h 30 min", "0%", "0", ""]);
  await expect(row(page, /^K2 U233B/).locator("[data-missed=high]")).toHaveCount(0);
  await expect(row(page, /^K2 U233A/).locator("[data-missed=high]")).toHaveText("67%");
  await context.close();
});

test("2b. Group by educator names whoever answered first, and Not replied yet last", async ({ browser }) => {
  const context = await signedIn(browser, EDUCATOR.email);
  const page = await context.newPage();
  await page.goto("/children/parents/dashboard?by=educator");
  await expect(page.getByRole("row").nth(1)).toContainText(ASHA); // A and B were first answered by Asha
  await expect(row(page, ASHA).getByRole("cell").nth(1)).toHaveText("2");
  await expect(page.getByRole("row").last()).toContainText("Not replied yet");
  await context.close();
});

test("3. an educator sees only the class they teach @core", async ({ browser }) => {
  const context = await signedIn(browser, EDUCATOR.email);
  const page = await context.newPage();
  await page.goto("/children/parents/dashboard?by=class");
  await expect(row(page, /^K2 U233A/)).toHaveCount(1);
  await expect(row(page, /^K2 U233B/)).toHaveCount(0);
  await expect(page.getByRole("row")).toHaveCount(2); // the heading and their class
  await expect(page.getByText("You see only the classes you teach.")).toBeVisible();
  await expect(page.locator("[data-stat=tickets]")).toContainText("3");
  await context.close();
});

test("4. a role without the parent tickets right is refused @core", async ({ browser }) => {
  const context = await signedIn(browser, OFFICE.email);
  const page = await context.newPage();
  await page.goto("/children/parents/dashboard");
  await expect(page.getByRole("heading", { name: "Not yours to open" })).toBeVisible();
  await expect(page.getByText("Median first reply")).toHaveCount(0);
  await context.close();
});

test("5. Late only keeps the rows with a late ticket, and the queue and its numbers are two views of the Tickets tab", async ({ browser }) => {
  const context = await signedIn(browser, EDUCATOR.email);
  const page = await context.newPage();
  await page.goto("/children/parents/dashboard");
  await expect(page.locator("[data-segments=show]").getByRole("link", { name: /^Late only 1$/ })).toBeVisible();
  await page.locator("[data-segments=show]").getByRole("link", { name: /^Late only/ }).click();
  await expect(row(page, /^Absence/)).toHaveCount(1);
  await expect(row(page, /^Late, early/)).toHaveCount(0);
  // ADR 0257: How we're doing is inside Parents › Tickets, beside the queue, not a Parents tab of its own
  await expect(page.locator("[data-tickets-tabs]").getByRole("link", { name: "How we're doing" })).toHaveAttribute("aria-current", "page");
  await expect(page.locator("[data-tickets-tabs]").getByRole("link", { name: "Queue" })).toBeVisible();
  await expect(page.locator("[data-messages-tabs]").getByRole("link", { name: "How we're doing" })).toHaveCount(0); // ADR 0265: Messages' tabs
  await context.close();
});
