/**
 * U260 — Work › Playbooks (ADR 0260). Checks, never layout:
 *   1 the coordinator makes a playbook, adds a step with a must-send document; both are in the database and the playbook is listed
 *   2 the playbook's page shows the step with its role, days before and the document marked "Must send"
 *   3 an educator reads the playbook but has no New playbook, Add a step or Change; the door refuses their change
 * Made-up rows tagged per run, taken out after. Work is opened to every role for the educator's check (config work.on), then put back.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { EDUCATOR, signedInAs } from "./inventory-fixtures";
import { aPerson, aSetting } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U260P${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
const NAME = `${TAG} Learning Showcase`;
const DOC = `${TAG} Evaluation sheet`;
let restore: (() => Promise<void>) | null = null;
let playbook = "";
let educator = "";

test.beforeAll(async () => {
  educator = (await aPerson(sql, EDUCATOR)).id;
  restore = await aSetting(sql, "work.on", { roles: "all" });
  const [{ tenant }] = await sql<{ tenant: string }[]>`select id as tenant from tenant limit 1`;
  const [{ id }] = await sql<{ id: string }[]>`insert into document (tenant_id, title, category) values (${tenant}, ${DOC}, 'Forms') returning id::text`;
  const body = Buffer.from(`%PDF-1.4\n% ${TAG}\n%%EOF\n`);
  await sql`insert into document_version (tenant_id, document_id, n, file_name, mime, size_bytes, body) values (${tenant}, ${id}, 1, 'evaluation.pdf', 'application/pdf', ${body.length}, ${body})`;
});
test.afterAll(async () => {
  await restore?.();
  const pb = sql`(select id from playbook where name like ${`${TAG}%`})`;
  await sql`delete from playbook_step where playbook_id in ${pb}`;
  await sql`delete from playbook where name like ${`${TAG}%`}`;
  await sql`alter table document_version disable trigger document_version_kept`;
  await sql`delete from document_version where document_id in (select id from document where title like ${`${TAG}%`})`;
  await sql`alter table document_version enable trigger document_version_kept`;
  await sql`delete from document where title like ${`${TAG}%`}`;
  await sql.end();
});

test("1. the coordinator makes a playbook and a step with a must-send document, and it lists", async ({ page }) => {
  await page.goto("/work/playbooks");
  await page.getByRole("button", { name: "New playbook" }).first().click();
  const box = page.getByRole("dialog", { name: "New playbook" });
  await box.getByLabel("Name").fill(NAME);
  await box.getByLabel("What it is for").fill("Families see the term's learning.");
  await box.getByRole("button", { name: "Make it" }).click();
  await expect(page.getByRole("heading", { level: 1, name: NAME })).toBeVisible();
  const [row] = await sql<{ id: string; kind: string }[]>`select id::text, kind from playbook where name = ${NAME} and removed_at is null`;
  expect(row.kind).toBe("event");
  playbook = row.id;

  await page.getByRole("button", { name: "Add a step" }).first().click();
  const step = page.getByRole("dialog", { name: "Add a step" });
  await step.getByLabel("What to do").fill("Send the evaluation sheet and its first-pager");
  await step.getByLabel("Days before the event").fill("14");
  await step.getByLabel("Instructions").fill("Give every class teacher the sheet.");
  await step.getByLabel("Do's (one a line)").fill("Send it in the class group\nAsk for a thumbs-up");
  await step.getByLabel("Don'ts (one a line)").fill("Wait for the last week");
  await step.getByLabel(`${DOC}: what it is for`).selectOption("must_send");
  await step.getByRole("button", { name: "Save the step" }).click();
  await expect(page.locator("main")).toContainText("Send the evaluation sheet and its first-pager");

  const [s] = await sql<{ days_before: number; dos: string[]; donts: string[]; docs: { need: string }[] }[]>`
    select days_before, dos, donts, docs from playbook_step where playbook_id = ${playbook} and removed_at is null`;
  expect(s.days_before).toBe(14);
  expect(s.dos).toEqual(["Send it in the class group", "Ask for a thumbs-up"]);
  expect(s.donts).toEqual(["Wait for the last week"]);
  expect(s.docs).toHaveLength(1);
  expect(s.docs[0].need).toBe("must_send");

  await page.goto("/work/playbooks");
  const list = page.locator("main table tbody tr").filter({ hasText: NAME });
  await expect(list).toBeVisible();
  await expect(list).toContainText("Event");
});

test("2. the playbook's page shows the step, its days before and the must-send document", async ({ page }) => {
  await page.goto(`/work/playbooks/${playbook}`);
  const step = page.locator("[data-step]").filter({ hasText: "Send the evaluation sheet" });
  await expect(step).toContainText("14 days before");
  await expect(step).toContainText("Send it in the class group");
  await expect(step).toContainText("Wait for the last week");
  await expect(step.locator('[data-doc-need="must_send"]')).toContainText(DOC);
  await expect(step.locator('[data-doc-need="must_send"]')).toContainText("Must send");
});

test("3. an educator reads the playbook, cannot edit it, and the door refuses", async ({ browser }) => {
  const context = await signedInAs(browser, "educator", { width: 1440, height: 900 });
  const edu = await context.newPage();
  await edu.goto(`/work/playbooks/${playbook}`);
  await expect(edu.locator("main")).toContainText("Send the evaluation sheet");
  await expect(edu.locator("main")).toContainText("Must send");
  await expect(edu.getByRole("button", { name: "Add a step" })).toHaveCount(0);
  await expect(edu.getByRole("button", { name: "Change the playbook" })).toHaveCount(0);
  await edu.goto("/work/playbooks");
  await expect(edu.getByRole("button", { name: "New playbook" })).toHaveCount(0);
  await expect(edu.locator("main table tbody tr").filter({ hasText: NAME })).toBeVisible();
  // the database refuses an educator's change too, in its own words
  await expect(
    sql.begin(async (tx) => {
      await tx`select set_config('app.staff_id', ${educator}, true)`;
      await tx`select public.playbook_save(${playbook}::uuid, ${`${NAME} changed`}, 'event', null, null)`;
    }),
  ).rejects.toThrow(/keeper|change/);
  const [{ name }] = await sql<{ name: string }[]>`select name from playbook where id = ${playbook}`;
  expect(name).toBe(NAME);
  await context.close();
});
