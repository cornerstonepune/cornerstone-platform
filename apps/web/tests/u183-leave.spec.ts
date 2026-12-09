/**
 * U183 — SO-leave, /staff/leave (ADR 0167, ticket #1175). Never layout. The checks:
 *   1 an educator, on a phone, asks for a day's leave and sees it waiting; asking for the same day again is refused
 *   2 the coordinator approves it; the day's Cover shows the gap in the educator's class, and naming a cover makes that
 *     person the class's cover for that one day; a decline needs a reason
 *   3 an educator sees no "To decide" and cannot decide (@core)
 * The class is the run's own, with the inventory educator as its class educator for the run only (the grant is ended
 * after). The day is a Monday some weeks ahead, picked at random, so a rerun never meets its own earlier request. The
 * cover is a made-up member of staff (Bina Basil). Requests and grants stay (a grant is never deleted).
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { EDUCATOR, inventoryRows, signedInAs } from "./inventory-fixtures";
import { aClass, aPerson } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U183${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const CLASS = `L${TAG.slice(4)}`;
const COVER = { email: "u183-cover@cornerstone.test", name: "Bina Coverdale", role: "educator" };
let classId: string;
let educator: string;
let cover: string;
let day: string;
let nextDay: string;
let grant: string;

test.beforeAll(async () => {
  await inventoryRows(sql);
  await aClass(sql, CLASS, "G2", ["Alba Ant"]);
  [{ id: classId }] = await sql<{ id: string }[]>`select id from school_class where label = ${CLASS} order by created_at desc limit 1`;
  [{ id: educator }] = await sql<{ id: string }[]>`select staff_id as id from pii.staff where email = ${EDUCATOR.email}`;
  cover = (await aPerson(sql, COVER)).id;
  [{ id: grant }] = await sql<{ id: string }[]>`
    insert into staff_role_grant (tenant_id, staff_id, role_code, school_class_id, valid_from, granted_by)
    select tenant_id, ${educator}, 'class_teacher', id, current_date - 1, 'u183 spec' from school_class where id = ${classId}
    returning id`;
  const weeks = 2 + Math.floor(Math.random() * 40);
  [{ day, nextDay }] = await sql<{ day: string; nextDay: string }[]>`
    with t as (select internal.school_day(tenant_id, now()) as d from school_class where id = ${classId}),
         m as (select (d + (8 - extract(isodow from d))::int + 7 * ${weeks})::date as mon from t)
    select mon::text as day, (mon + 1)::text as "nextDay" from m`;
});
test.afterAll(async () => {
  await sql`update staff_role_grant set valid_to = valid_from where id = ${grant}`;
  // the run's own requests go again, so a later run's random Monday never meets this run's days
  await sql`delete from leave_request where note like ${`%${TAG}`}`;
  await sql.end();
});

test("1. an educator asks for a day's leave on a phone and sees it waiting; the same day again is refused", async ({ browser }) => {
  const context = await signedInAs(browser, "educator", { width: 390, height: 844 });
  const page = await context.newPage();
  await page.goto("/staff/leave");
  await expect(page.getByRole("heading", { level: 1, name: "Leave" })).toBeVisible();
  const ask = page.getByRole("region", { name: "Ask for leave" });
  const fill = async () => {
    await ask.getByLabel("From").fill(day);
    await ask.getByLabel("To").fill(day);
    await ask.getByLabel("Part").selectOption({ label: "Whole day" });
    await ask.getByLabel("Kind").selectOption({ label: "Sick" });
    await ask.getByLabel("Note").fill(`dentist ${TAG}`);
    await ask.getByRole("button", { name: "Send to the coordinator" }).click();
  };
  await fill();
  await expect(page.getByText("Sent to the coordinator.")).toBeVisible();
  const mine = page.getByRole("region", { name: "Your requests" });
  await expect(mine.getByRole("row").filter({ hasText: `dentist ${TAG}` })).toContainText("waiting");
  await fill();
  await expect(page.getByText("You have already asked for some of those days.")).toBeVisible();
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from leave_request where staff_id = ${educator} and note = ${`dentist ${TAG}`}`;
  expect(n).toBe(1);
  await context.close();
});

test("2. the coordinator approves it, the day's cover shows the gap, a named cover holds the class that day; a decline needs a reason", async ({ page }) => {
  const [{ id }] = await sql<{ id: string }[]>`select id from leave_request where staff_id = ${educator} and note = ${`dentist ${TAG}`}`;
  await page.goto("/staff/leave");
  const decide = page.getByRole("region", { name: "To decide" });
  await expect(decide.getByRole("row").filter({ hasText: `dentist ${TAG}` })).toContainText(EDUCATOR.name);
  await page.goto(`/staff/leave?r=${id}`);
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Approved.", { exact: true })).toBeVisible();
  expect((await sql<{ status: string }[]>`select status from leave_request where id = ${id}`)[0].status).toBe("approved");

  await page.goto(`/staff/leave?on=${day}`);
  const gaps = page.getByRole("region", { name: "Cover" });
  const gap = gaps.getByRole("row").filter({ hasText: CLASS });
  await expect(gap).toContainText(EDUCATOR.name);
  await gap.getByLabel("Cover").selectOption({ label: COVER.name });
  await gap.getByRole("button", { name: "Name cover" }).click();
  await expect(page.getByText(new RegExp(`${COVER.name} covers .*${CLASS}`))).toBeVisible();
  const held = await sql<{ n: number }[]>`
    select count(*)::int as n from staff_role_grant
    where staff_id = ${cover} and role_code = 'cover_educator' and school_class_id = ${classId}
      and valid_from = ${day}::date and valid_to = ${day}::date`;
  expect(held[0].n).toBe(1);

  const [{ second }] = await sql<{ second: string }[]>`
    select leave_ask(${educator}, ${nextDay}::date, ${nextDay}::date, 'whole', 'personal', ${`family wedding ${TAG}`}) as second`;
  await page.goto(`/staff/leave?r=${second}`);
  await page.getByRole("button", { name: "Decline" }).click();
  await expect(page.getByText("Say why: nothing was declined.")).toBeVisible();
  await page.getByLabel("Reason").fill("Exams that week");
  await page.getByRole("button", { name: "Decline" }).click();
  await expect(page.getByText("Declined.", { exact: true })).toBeVisible();
  expect((await sql<{ status: string }[]>`select status from leave_request where id = ${second}`)[0].status).toBe("declined");
});

test("3. an educator sees no To decide and cannot decide @core", async ({ browser }) => {
  const [{ id }] = await sql<{ id: string }[]>`
    select leave_ask(${cover}, ${nextDay}::date, ${nextDay}::date, 'whole', 'training', ${`course ${TAG}`}) as id`;
  const context = await signedInAs(browser, "educator", { width: 390, height: 844 });
  const page = await context.newPage();
  await page.goto(`/staff/leave?r=${id}`);
  await expect(page.getByRole("heading", { level: 1, name: "Leave" })).toBeVisible();
  await expect(page.getByRole("region", { name: "To decide" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await expect(page.getByText(`course ${TAG}`)).toHaveCount(0);
  await context.close();
});
