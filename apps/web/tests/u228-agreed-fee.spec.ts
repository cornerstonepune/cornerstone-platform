/**
 * U228 — an owner sets a child's agreed fee and its instalments at admission (ADR 0228). Checks, never layout:
 *   1 an owner opens the family's Fee and instalments tab, sets Arjun's 2027-28 fee from ₹1,65,000 to ₹1,30,000: the instalments
 *     to come share what is left, an added one joins them, a typed amount stays ("you set"); one Save (redrawn 16 Dec, ADR 0228
 *     amendment 2): the page says so and the database holds the agreement and the lines
 *   2 the coordinator (the fees right, not "Agreed fees") sees the agreed fee but has no way to change it
 *   3 the parent's Fees page shows the school's fee, the concession and the agreed fee, and never the reason
 *   4 instalments that don't add up to the agreed fee are refused on the page and nothing is written
 * Money is never deleted: each run leaves its tagged family behind; `forgetDesk` takes the made-up children out.
 */
import { createHmac } from "node:crypto";
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { aDesk, forgetDesk, parentSignedIn, type DeskRows } from "./parent-desk-rows";
import { aPerson } from "./rows";
import { FAKE_STAFF } from "./fake-names";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U228${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const OWNER = `owner-${TAG.toLowerCase()}@cornerstone.test`;
const WHY = `Founder's concession ${TAG}`;
let d: DeskRows;

async function owner(browser: Browser) {
  const body = `${Buffer.from(OWNER).toString("base64url")}.${Date.now() + 3_600_000}`;
  const mac = createHmac("sha256", process.env.E2E_AUTH_SECRET!).update(body).digest("hex");
  const context = await browser.newContext({ baseURL: "http://localhost:3100", viewport: { width: 1440, height: 900 } });
  await context.addCookies([{ name: "cs_staff", value: `${body}.${mac}`, domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return { context, page: await context.newPage() };
}
const drawer = () => `/fees?year=2027-28&q=${encodeURIComponent(`Arjun${TAG}`)}&drawer=${d.family}&tab=fee`;

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
  const { id } = await aPerson(sql, { email: OWNER, name: FAKE_STAFF[6], role: "owner" });
  // the whole-school reach comes from an open grant, as global-setup gives its coordinator one
  await sql`
    insert into staff_role_grant (tenant_id, staff_id, role_code, valid_from, granted_by)
    select s.tenant_id, s.id, 'owner', current_date - 1, 'u228' from staff s where s.id = ${id}::uuid`;
});
test.afterAll(async () => {
  await forgetDesk(sql, d);
  await sql.end();
});

test("1. an owner sets Arjun's agreed fee: the instalments to come share what is left, a typed one stays, one Save", async ({ browser }) => {
  const { context, page } = await owner(browser);
  await page.goto(drawer());
  await page.getByRole("region", { name: new RegExp(`^Arjun${TAG}.*'s agreed fee$`) }).getByRole("button", { name: "Set agreed fee" }).click();
  const form = page.getByRole("form", { name: new RegExp(`^Arjun${TAG}.*'s agreed fee for 2027-28$`) });
  // the seat line (15 Dec 2026) is already due and stays; the two instalments to come share the rest of 1,30,000
  await form.getByLabel("Agreed fee for 2027-28").fill("130000");
  await expect(form.getByLabel("Instalment 2 amount")).toHaveValue("52500");
  await expect(form.getByLabel("Instalment 3 amount")).toHaveValue("52500");
  await form.getByRole("button", { name: "Add instalment" }).click();
  await form.getByLabel("Instalment 4 due on").fill("2027-08-20");
  await form.getByLabel("Instalment 2 amount").fill("45000");
  await expect(form.getByRole("list", { name: "Instalments" }).getByText("you set")).toBeVisible();
  await expect(form.getByLabel("Instalment 3 amount")).toHaveValue("30000");
  await expect(form.getByLabel("Instalment 4 amount")).toHaveValue("30000");
  await form.getByLabel(/^Why/).fill(WHY);
  await form.getByRole("button", { name: "Save fee plan" }).click();
  await expect(page.getByText("Agreed fee saved.")).toBeVisible();
  const [a] = await sql<{ school: string; agreed: string; reason: string }[]>`
    select school_fee::text as school, agreed_fee::text as agreed, reason from fee_agreement where child_id = ${d.arjun}`;
  expect(a).toEqual({ school: "165000.00", agreed: "130000.00", reason: WHY });
  const lines = await sql<{ amount: string; due: string }[]>`
    select c.amount::text as amount, c.due_on::text as due from fee_charge c
    where c.child_id = ${d.arjun} and c.kind = 'instalment' and c.agreement_id is not null order by c.due_on`;
  expect(lines).toEqual([
    { amount: "45000.00", due: "2027-03-20" },
    { amount: "30000.00", due: "2027-08-20" },
    { amount: "30000.00", due: "2027-11-20" },
  ]);
  await context.close();
});

test("2. the coordinator sees the agreed fee but cannot change it", async ({ page }) => {
  await page.goto(drawer());
  await expect(page.getByRole("list", { name: new RegExp(`^Arjun${TAG}.*'s agreed fee history$`) })).toContainText(WHY);
  await expect(page.getByRole("button", { name: /(Set|Change) agreed fee/ })).toHaveCount(0);
});

test("3. the parent sees the school's fee, the concession and the agreed fee, never the reason", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/pay");
  const card = page.getByRole("main").getByRole("region", { name: new RegExp(`^Arjun${TAG}.*'s fee, 2027-28$`) });
  await expect(card.getByText("₹1,65,000")).toBeVisible();
  await expect(card.getByText("₹35,000")).toBeVisible();
  await expect(card.getByText("₹1,30,000")).toBeVisible();
  await expect(page.getByText(WHY)).toHaveCount(0);
  await context.close();
});

test("4. instalments that don't add up to the agreed fee are refused and nothing is written", async ({ browser }) => {
  const { context, page } = await owner(browser);
  await page.goto(`/fees?year=2027-28&q=${encodeURIComponent(`Riya${TAG}`)}&drawer=${d.family}&tab=fee`);
  const before = await sql`select count(*)::int as n from fee_agreement where family_id = ${d.family}`;
  const form = page.getByRole("form", { name: new RegExp(`^Riya${TAG}.*'s agreed fee for 2027-28$`) });
  await page.getByRole("region", { name: new RegExp(`^Riya${TAG}.*'s agreed fee$`) }).getByRole("button", { name: "Set agreed fee" }).click();
  await form.getByLabel("Agreed fee for 2027-28").fill("100000");
  await form.getByLabel("Instalment 2 amount").fill("10000");
  await form.getByLabel("Instalment 3 amount").fill("10000");
  await form.getByLabel(/^Why/).fill(WHY);
  await form.getByRole("button", { name: "Save fee plan" }).click();
  await expect(form.getByRole("alert")).toBeVisible();
  expect(await sql`select count(*)::int as n from fee_agreement where family_id = ${d.family}`).toEqual(before);
  await context.close();
});
