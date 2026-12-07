/**
 * A child in no class does not take Today down.
 *
 * A child's class and roll live in their open enrolment (CP-27). A child between classes, or imported before they are
 * placed, has none, so every row about them says no section. Today's tasks carried that nothing as a class of its own
 * and sorted the filter's class list by name: `null.localeCompare` threw inside the page, and My day — the first page
 * an educator opens — answered "This page could not load" for everybody, not only for that child (7 Dec 2026, seen on
 * a copy that 245 unplaced children had been left in).
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aReadPaper } from "./rows";
import { workCards } from "./today-work";

const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const QR = "CSNOCLASS1";
let child: string;

test.beforeAll(async () => {
  const [{ id: t }] = await sql<{ id: string }[]>`select id from tenant limit 1`;
  // a child row with no enrolment at all: in no class, so `child_now` gives them no section
  [{ id: child }] = await sql<{ id: string }[]>`insert into child (tenant_id, band) values (${t}, 'G2') returning id`;
  await sql`insert into pii.child (tenant_id, child_id, first_name) values (${t}, ${child}, 'Unplaced')`;
  const [ws] = await sql<{ id: string; item_ids: string[] }[]>`
    select id, item_ids from sheet_template where source = 'library' and retired_at is null and difficulty = 'Medium'
    order by code limit 1`;
  // a paper of theirs waiting to be checked: a task of no class
  await aReadPaper(sql, {
    qr: QR,
    child,
    template: ws.id,
    items: ws.item_ids.slice(0, 2),
    reads: [{ status: "correct", read: "1" }, { status: "needs_teacher", read: "7" }],
  });
});

test.afterAll(async () => {
  // the paper goes, so no other spec counts it; the child stays, because what they answered is append-only and a child
  // in no class is what this spec says the pages must bear
  await sql`update sheet_instance set print_status = 'void' where qr_code = ${QR}`;
  await sql.end();
});

test("Today opens, and shows the work waiting, with a child who is in no class", async ({ page }) => {
  await page.goto("/my-day");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(page.getByText("This page could not load")).toHaveCount(0);
  await expect(workCards(page).first(), "the board of what waits still draws").toBeVisible();
});
