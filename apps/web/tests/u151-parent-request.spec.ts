/**
 * U151 — SO-parent-request, /parent/send ("Tell the school", ADR 0273, replacing ADR 0145's three kinds). Never layout. The checks:
 *   1 an absence is about one child: with two children no child is picked until the parent picks one (no "The whole family");
 *     it is filed for that child, typed "absence", with channel 'page', and the parent is back on /parent
 *   2 two taps sort it: a group, then one of the school's ticket types; the form is filed with that type and its ticket takes it;
 *     "Both" is about no single child
 *   3 with one child in the family that child is picked already
 *   4 an absence with no child is refused by its code (`?refused=child`) and nothing is filed; the type is kept
 *   5 a photo alone is enough: it is filed with the request, and the words say so
 *   9 an absence for both children files one each, once
 * Made-up rows only (tests/parent-desk-rows.ts); nothing is posted to WhatsApp or Chatwoot.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aDesk, forgetDesk, parentSignedIn, type DeskRows } from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U151${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: DeskRows;

type Filed = { kind: string; type_code: string | null; child_id: string | null; body: string; absent_from: string | null; absent_to: string | null; channel: string };
const filed = (words: string) =>
  sql<Filed[]>`
    select kind, type_code, child_id, body, absent_from::text, absent_to::text, channel from pii.parent_request
    where body = ${words}`;

/** A chip (a radio drawn as a label) is picked by tapping its words. */
const chip = (page: Page, words: string) => page.locator("label", { hasText: words }).first().click();

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
});
test.afterAll(async () => {
  await forgetDesk(sql, d);
  await sql.end();
});

test("1. a parent tells the school one child will be absent @core", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/send?kind=absence");
  await expect(page.getByRole("radio", { name: "Absence / leave" })).toBeChecked();
  await expect(page.getByRole("radio", { name: `Arjun${TAG}` })).not.toBeChecked();
  await expect(page.getByText("The whole family")).toHaveCount(0);
  await chip(page, `Arjun${TAG}`);
  await page.getByLabel("From", { exact: true }).fill("2027-01-11");
  await page.getByLabel("To", { exact: true }).fill("2027-01-12");
  await page.getByLabel("What would you like to tell us?").fill(`Wedding ${TAG}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page).toHaveURL(/\/parent\?sent=1$/);
  expect(await filed(`Wedding ${TAG}`)).toEqual([
    { kind: "absence", type_code: "absence", child_id: d.arjun, body: `Wedding ${TAG}`, absent_from: "2027-01-11", absent_to: "2027-01-12", channel: "page" },
  ]);
  await context.close();
});

test("2. two taps sort it: the group, then the type, and the ticket takes the type", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/send");
  await expect(page.getByLabel("From", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: /Fees and services/ }).click();
  await chip(page, "Fees and payments");
  await expect(page.getByText("Goes to the founders.", { exact: false })).toBeVisible();
  await chip(page, "Both");
  await page.getByLabel("What would you like to tell us?").fill(`Fees ${TAG}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page).toHaveURL(/\/parent\?sent=1$/);
  expect(await filed(`Fees ${TAG}`)).toEqual([
    { kind: "concern", type_code: "fees", child_id: null, body: `Fees ${TAG}`, absent_from: null, absent_to: null, channel: "page" },
  ]);
  const [t] = await sql<{ type_code: string }[]>`select t.type_code from ticket t join pii.parent_request r on r.id = t.request_id where r.body = ${`Fees ${TAG}`}`;
  expect(t.type_code).toBe("fees");
  await page.goto("/parent/send?kind=grievance");
  await expect(page.getByRole("radio", { name: "Complaint about the school" })).toBeChecked();
  await context.close();
});

test("3. with one child in the family that child is picked already", async ({ browser }) => {
  // the second family keeps one child: its brother leaves the school (forgetDesk makes him inactive anyway)
  await sql`update child set active = false where id = ${d.other.arjun}`;
  const context = await parentSignedIn(browser, d.otherMother, d.other.phone);
  const page = await context.newPage();
  await page.goto("/parent/send?kind=absence");
  await expect(page.getByRole("radio", { name: `RiyaX${TAG}` })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Both" })).toHaveCount(0);
  await page.getByLabel("From", { exact: true }).fill("2027-01-13");
  await page.getByLabel("To", { exact: true }).fill("2027-01-13");
  await page.getByLabel("What would you like to tell us?").fill(`Fever ${TAG}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page).toHaveURL(/\/parent\?sent=1$/);
  expect(await filed(`Fever ${TAG}`)).toEqual([
    { kind: "absence", type_code: "absence", child_id: d.other.riya, body: `Fever ${TAG}`, absent_from: "2027-01-13", absent_to: "2027-01-13", channel: "page" },
  ]);
  await context.close();
});

test("4. an absence with no child is refused by its code and nothing is sent", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/send?kind=absence");
  await page.getByLabel("From", { exact: true }).fill("2027-01-11");
  await page.getByLabel("To", { exact: true }).fill("2027-01-12");
  await page.getByLabel("What would you like to tell us?").fill(`Nobody ${TAG}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page).toHaveURL(/\/parent\/send\?type=absence&refused=child$/);
  await expect(page.getByText("Say which child will be absent: nothing was sent.")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Absence / leave" })).toBeChecked();
  expect(await filed(`Nobody ${TAG}`)).toEqual([]);
  await page.goto("/parent/send?kind=concern&refused=words");
  await expect(page.getByText("Write a few words, record a voice note or add a photo: nothing was sent.")).toBeVisible();
  await context.close();
});

test("5. a photo alone is enough: it goes with the request", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/send");
  await page.getByRole("button", { name: /Day to day/ }).click();
  await chip(page, "Lost belongings");
  await chip(page, `Riya${TAG}`);
  await page.locator("input[type=file]").setInputFiles({ name: `bottle-${TAG}.png`, mimeType: "image/png", buffer: Buffer.from("89504e470d0a1a0a", "hex") });
  await expect(page.getByText(`bottle-${TAG}.png`)).toBeVisible();
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page).toHaveURL(/\/parent\?sent=1$/);
  const [r] = await sql<{ id: string; body: string; type_code: string; files: number }[]>`
    select r.id, r.body, r.type_code, (select count(*)::int from pii.parent_request_file f where f.request_id = r.id) as files
    from pii.parent_request r where r.child_id = ${d.riya} and r.type_code = 'belongings'`;
  expect([r.body, r.files]).toEqual(["(a photo or file)", 1]);
  await sql`delete from pii.parent_request_file where request_id = ${r.id}`;
  await context.close();
});

test("6. a day that is not a calendar day is refused, and two days compare as dates (#1156)", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  for (const [from, to] of [["infinity", "infinity"], ["2027-01-11", "infinity"], ["12027-01-01", "12027-01-02"]]) {
    await page.goto("/parent/send?kind=absence");
    await chip(page, `Arjun${TAG}`);
    // a date box keeps only real days: type them as text, as a hand-made post would carry them
    await page.locator("input[name=from], input[name=to]").evaluateAll((boxes) => boxes.forEach((b) => ((b as HTMLInputElement).type = "text")));
    await page.getByLabel("From", { exact: true }).fill(from);
    await page.getByLabel("To", { exact: true }).fill(to);
    await page.getByLabel("What would you like to tell us?").fill(`Forever ${TAG}`);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page).toHaveURL(/\/parent\/send\?type=absence&refused=days$/);
  }
  expect(await filed(`Forever ${TAG}`)).toEqual([]);
  await context.close();
});

test("7. the same words sent again from another page within two minutes file once (#1156)", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  for (let i = 0; i < 2; i++) {
    const page = await context.newPage();
    await page.goto("/parent/send?type=health");
    await page.getByLabel("What would you like to tell us?").fill(`Twice ${TAG}`);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page).toHaveURL(/\/parent\?sent=1$/);
  }
  expect(await filed(`Twice ${TAG}`)).toHaveLength(1);
  await context.close();
});

test("8. a child that is not an id, posted by hand, is refused as failed and nothing is filed (#1156 review)", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/send?type=health");
  // a hand-made post: a child field that is not an id, first in the form
  await page.locator("form[data-block=Form]").evaluate((f) => f.prepend(Object.assign(document.createElement("input"), { type: "hidden", name: "child", value: "abc" })));
  await page.getByLabel("What would you like to tell us?").fill(`Notanid ${TAG}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page).toHaveURL(/\/parent\/send\?type=health&refused=failed$/);
  expect(await filed(`Notanid ${TAG}`)).toEqual([]);
  await context.close();
});

test("9. an absence for both children files one for each, and pressing Send again files nothing more", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  for (let i = 0; i < 2; i++) {
    const page = await context.newPage();
    await page.goto("/parent/send?kind=absence");
    await chip(page, "Both");
    await page.getByLabel("From", { exact: true }).fill("2027-02-15");
    await page.getByLabel("To", { exact: true }).fill("2027-02-16");
    await page.getByLabel("What would you like to tell us?").fill(`Trip ${TAG}`);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page).toHaveURL(/\/parent\?sent=1$/);
  }
  const rows = await filed(`Trip ${TAG}`);
  expect(rows.map((r) => r.child_id).sort()).toEqual([d.arjun, d.riya].sort());
  await context.close();
});
