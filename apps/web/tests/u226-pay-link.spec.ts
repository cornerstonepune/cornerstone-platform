/**
 * U226 — a family pays from a link, straight to the school's bank (ticket #1586, ADR 0227). Never layout. The checks:
 *   1 the signed-in Pay page offers "Pay ₹<due> by UPI" (a upi://pay link to the school's own UPI id, the amount and the
 *     family's reference filled in) and bank transfer details with the reference, each with a Copy button
 *   2 on a computer the same link is a QR picture to scan
 *   3 above ₹1,00,000 the page says UPI stops there and to pay by bank transfer
 *   4 while the school's switch is off, a pay link opens nothing
 *   5 switched on, the link opens the family's pay page with no sign-in: what is due and how to pay, never the statement
 *     or the console's tabs; search engines and other sites are told nothing
 *   6 a claim sent from the link is the link's parent's, and the lines then read "Checking"
 *   7 an unknown or ended link opens nothing, and never sends the parent to a sign-in page
 *   8 the office's click on a reminder makes that parent's link and puts it in the WhatsApp message; switched off, no link
 *   9 the fee desk's panel and Remind page point at that click while the switch is on, and viewing them makes no link;
 *     an educator's click is refused and makes none
 *  10 a family with five claims waiting is asked to wait for the office
 * Made-up rows only (tests/pay-rows.ts); nothing is paid and nothing is sent anywhere.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { messageAbout, openNow } from "./family-page";
import { inventoryRows, signedInAs } from "./inventory-fixtures";
import { hashOf, parentSignedIn, signedOut } from "./parent-desk-rows";
import { aPay, claimsOf, dayFrom, forgetPay, PNG, type PayRows } from "./pay-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U226${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const WIDE = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };
let d: PayRows;
let to: { upi: string; account_name: string; account_number: string; ifsc: string };
let ref: string;

const refOf = (family: string) => `CS-${family.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
const turn = (on: boolean) => sql`
  insert into config (tenant_id, key, value, description) values (${d.tenant}, 'fees.pay_link', ${sql.json({ on, days: 14 })}, 'a browser test')
  on conflict (tenant_id, key) do update set value = excluded.value`;
/** A pay link as the engine would have made it, for this parent; `ended` makes one whose 14 days are over. */
async function aPayLink(parent: string, token: string, ended = false) {
  await sql`
    insert into parent_pay_link (tenant_id, parent_id, token_hash, made_by, created_at, expires_at)
    values (${d.tenant}, ${parent}, ${hashOf(token)}, 'a browser test',
            now() - ${ended ? "15 days" : "0 days"}::interval, now() + ${ended ? "-1 days" : "14 days"}::interval)`;
}
const linksOf = async (parent: string) => sql<{ token_hash: string; made_by: string; live: boolean }[]>`
  select token_hash, made_by, expires_at > now() as live from parent_pay_link where parent_id = ${parent} order by created_at, id`;
/** The UPI link on the page, read as its parts. */
async function upi(page: Page) {
  const href = await page.locator('a[href^="upi://pay?"]').first().getAttribute("href");
  return new URL(href!.replace("upi://pay", "https://upi.test/pay")).searchParams;
}
const token = (n: number) => `${TAG}-token-${n}-${Math.random().toString(36).slice(2)}`;

test.beforeAll(async () => {
  await inventoryRows(sql);
  d = await aPay(sql, TAG);
  [{ value: to }] = await sql<{ value: typeof to }[]>`select value from config where tenant_id = ${d.tenant} and key = 'fees.pay_to'`;
  ref = refOf(d.family);
  await turn(false);
});
test.afterAll(async () => {
  await turn(false);
  await forgetPay(sql, d);
  await sql.end();
});

test("1. the Pay page offers UPI with the amount and the family's reference filled in, and bank transfer with Copy", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await context.newPage();
  await page.goto("/parent/pay");
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: "Pay ₹40,000 by UPI" })).toBeVisible();
  const q = await upi(page);
  expect(Object.fromEntries(q)).toEqual({ pa: to.upi, pn: to.account_name, am: "40000.00", cu: "INR", tn: `School fees ${ref}` });
  await expect(main.getByText("Pay by bank transfer (NEFT or IMPS)")).toBeVisible();
  for (const words of [to.account_name, to.account_number, to.ifsc, ref]) await expect(main.getByText(words, { exact: false }).first()).toBeVisible();
  await expect(main.getByText("Write this reference in the remarks")).toBeVisible();
  for (const [name, value] of [["Copy account number", to.account_number], ["Copy IFSC", to.ifsc], ["Copy reference", ref], ["Copy UPI ID", to.upi]] as const) {
    await main.getByRole("button", { name }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(value);
  }
  await expect(main.getByText(/UPI apps usually stop at/)).toHaveCount(0); // 40,000 is under the limit
  await context.close();
});

test("2. on a computer the same link is a QR picture to scan", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone, WIDE);
  const page = await context.newPage();
  await page.goto("/parent/pay");
  const qr = page.getByRole("main").getByRole("img", { name: "UPI QR code for ₹40,000" });
  await expect(qr).toBeVisible();
  expect(await qr.getAttribute("src")).toMatch(/^data:image\/png;base64,/);
  await expect(page.getByRole("main").getByText("Scan with any UPI app on your phone")).toBeVisible();
  await context.close();
});

test("3. above ₹1,00,000 the page says UPI stops there and to pay by bank transfer", async ({ browser }) => {
  const [{ plan }] = await sql<{ plan: string }[]>`select id as plan from fee_plan where tenant_id = ${d.tenant} and year_label = '2027-28'`;
  await sql`
    insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount, due_on, recorded_by)
    values (${d.tenant}, ${plan}, ${d.other.family}, ${d.other.arjun}, 'instalment', 2, '1st instalment', 125000,
            ${await dayFrom(sql, d.tenant, -3)}::date, 'a browser test')`;
  const context = await parentSignedIn(browser, d.otherMother, d.other.phone);
  const page = await context.newPage();
  await page.goto("/parent/pay");
  const main = page.getByRole("main");
  // the fixture's ₹30,000 is already being checked, so ₹1,25,000 of the ₹1,55,000 is left to pay, and that is what UPI would be asked for
  await expect(main.getByText(/Due now\s*₹1,55,000/)).toBeVisible();
  await expect(main.getByText(/₹1,25,000 is left to pay/)).toBeVisible();
  await expect(main.getByText("UPI apps usually stop at ₹1,00,000 a day. For this amount, pay by bank transfer.")).toBeVisible();
  await expect(main.getByText(refOf(d.other.family)).first()).toBeVisible();
  await context.close();
});

test("4. while the switch is off a pay link opens nothing", async ({ browser }) => {
  const t = token(4);
  await aPayLink(d.mother, t);
  const context = await signedOut(browser);
  const page = await context.newPage();
  await page.goto(`/pay/${t}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This link has ended");
  await expect(page.getByText("Ask the school office for a new one.")).toBeVisible();
  await expect(page.getByText("₹40,000")).toHaveCount(0);
  await expect(page.getByText(to.upi)).toHaveCount(0);
  await context.close();
});

test("5. switched on, the link opens the family's pay page with no sign-in, and only what paying needs", async ({ browser }) => {
  await turn(true);
  const t = token(5);
  await aPayLink(d.mother, t);
  const context = await signedOut(browser);
  const page = await context.newPage();
  await page.setViewportSize(PHONE); // most parents open the link on a phone, where UPI is a button
  await page.goto(`/pay/${t}`);
  expect(new URL(page.url()).pathname).toBe(`/pay/${t}`);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Pay school fees");
  await expect(main.getByText(/Due now\s*₹40,000/)).toBeVisible();
  await expect(main.getByRole("listitem").filter({ hasText: `Arjun${TAG}` })).toContainText("₹15,000");
  await expect(main.getByRole("listitem").filter({ hasText: `Seat confirmation · Riya${TAG}` })).toContainText("₹25,000");
  await expect(main.getByRole("link", { name: "Pay ₹40,000 by UPI" })).toBeVisible();
  expect((await upi(page)).get("tn")).toBe(`School fees ${ref}`);
  for (const words of [to.upi, to.account_number, to.ifsc, ref]) await expect(main.getByText(words, { exact: false }).first()).toBeVisible();
  await expect(main.getByRole("button", { name: "Send to the office" })).toBeVisible();
  // never the statement, a receipt, or the console around it
  await expect(page.getByRole("heading", { name: "Statement" })).toHaveCount(0);
  await expect(page.getByText(`UTR${TAG}`)).toHaveCount(0);
  for (const name of ["Progress", "Timetable", "Messages", "Home"]) await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
  await expect(page.locator('a[href^="/parent"]')).toHaveCount(0);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
  // the link opens again (a parent pays later than they read), and signs nobody in to the console
  await page.goto(`/pay/${t}`);
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Pay school fees");
  await page.goto("/parent");
  await expect(page).toHaveURL(/\/login\/parent/);
  await context.close();
});

test("6. a claim sent from the link is the link's parent's, and the lines then read Checking", async ({ browser }) => {
  const t = token(6);
  await aPayLink(d.mother, t); // made by hand here: the older test links stay live
  const reference = `4359${Math.floor(Math.random() * 1e8).toString().padStart(8, "0")}`;
  const context = await signedOut(browser);
  const page = await context.newPage();
  await page.goto(`/pay/${t}`);
  await page.getByLabel("Amount you paid").fill("40000");
  await page.getByLabel("Date", { exact: true }).fill(await dayFrom(sql, d.tenant, -1));
  await page.getByLabel(/UTR \/ transaction number/).fill(reference);
  await page.getByLabel("Screenshot").setInputFiles({ name: "screenshot.png", mimeType: "image/png", buffer: PNG });
  await page.getByRole("button", { name: "Send to the office" }).click();
  await expect(page.getByText(`Sent. ₹40,000, ref ${reference}. The office will check it against the bank.`)).toBeVisible();
  const [claim] = await claimsOf(sql, d.family);
  expect(claim).toMatchObject({ parent_id: d.mother, amount: "40000.00", reference, status: "submitted" });
  await page.goto(`/pay/${t}`);
  await expect(page.getByRole("main").getByText("Checking").first()).toBeVisible();
  await expect(page.getByRole("main").getByText("Not paid")).toHaveCount(0);
  expect(await claimsOf(sql, d.other.family)).toHaveLength(1); // the other family's claims are untouched
  await context.close();
});

test("7. an unknown or ended link opens nothing and never leads to a sign-in page", async ({ browser }) => {
  const ended = token(7);
  await aPayLink(d.mother, ended, true);
  const context = await signedOut(browser);
  const page = await context.newPage();
  for (const t of [ended, token(70), "x", "a".repeat(600)]) {
    await page.goto(`/pay/${t}`);
    expect(new URL(page.url()).pathname.startsWith("/pay/")).toBe(true);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This link has ended");
    await expect(page.getByText("₹40,000")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Send to the office" })).toHaveCount(0);
  }
  await context.close();
});

test("8. the office's click makes that parent's link and puts it in the WhatsApp message", async ({ page, browser }) => {
  const before = await linksOf(d.mother);
  const res = await page.request.get(`/fees/${d.family}/whatsapp?parent=0`, { maxRedirects: 0 });
  expect(res.status()).toBe(307);
  const location = res.headers()["location"];
  expect(location).toMatch(new RegExp(`^https://wa\\.me/91${d.phone}\\?text=`));
  const text = decodeURIComponent(location.split("?text=")[1]);
  const found = /\nPay here by UPI or bank transfer: http:\/\/localhost:3100\/pay\/([A-Za-z0-9_-]{43})\nWarm regards,\n/.exec(text);
  expect(found, text).not.toBeNull();
  const after = await linksOf(d.mother);
  expect(after).toHaveLength(before.length + 1);
  const made = after.find((l) => l.token_hash === hashOf(found![1]));
  expect(made).toMatchObject({ live: true });
  expect(made!.made_by).toContain("@"); // the member of staff who clicked
  expect(after.filter((l) => l.live)).toHaveLength(1); // the parent's older links ended
  // the link in the message opens the family's pay page
  const context = await signedOut(browser);
  const parent = await context.newPage();
  await parent.goto(`/pay/${found![1]}`);
  await expect(parent.getByRole("heading", { level: 1 })).toHaveText("Pay school fees");
  await expect(parent.getByText(/Due now\s*₹40,000/)).toBeVisible();
  await context.close();
  // the row's own Remind (no parent named) is the first parent's, with a link too
  const row = await page.request.get(`/fees/${d.family}/whatsapp`, { maxRedirects: 0 });
  expect(decodeURIComponent(row.headers()["location"])).toContain("http://localhost:3100/pay/");
  // a parent who is not in the reminder gets today's message, and no link is made
  const count = (await linksOf(d.mother)).length;
  const none = await page.request.get(`/fees/${d.family}/whatsapp?parent=7`, { maxRedirects: 0 });
  expect(none.status()).toBe(307);
  expect(decodeURIComponent(none.headers()["location"])).not.toContain("/pay/");
  expect(await linksOf(d.mother)).toHaveLength(count);
  // switched off: today's message, no link
  await turn(false);
  const off = await page.request.get(`/fees/${d.family}/whatsapp?parent=0`, { maxRedirects: 0 });
  expect(off.headers()["location"]).toMatch(new RegExp(`^https://wa\\.me/91${d.phone}\\?text=`));
  expect(decodeURIComponent(off.headers()["location"])).not.toContain("/pay/");
  expect(await linksOf(d.mother)).toHaveLength(count);
  await turn(true);
});

test("9. the family's page points at the click, viewing it makes no link, and an educator is refused", async ({ page, browser }) => {
  const count = (await linksOf(d.mother)).length;
  const click = `/fees/${d.family}/whatsapp?parent=0`;
  await page.goto(`/setup/families/${d.family}`);
  await expect(openNow(page, "to pay").getByRole("link", { name: new RegExp(`^(Send invoice|Remind).*Priya${TAG}`) })).toHaveAttribute("href", click);
  const remind = { name: `Remind Priya${TAG} on WhatsApp` };
  await expect((await messageAbout(page, d.family, "Fee reminder")).getByRole("link", remind)).toHaveAttribute("href", click);
  expect(await linksOf(d.mother)).toHaveLength(count); // a page view makes nothing
  const context = await signedInAs(browser, "educator", WIDE);
  const refused = await context.request.get(click, { maxRedirects: 0 });
  expect(refused.status()).toBe(403);
  expect(await linksOf(d.mother)).toHaveLength(count);
  await context.close();
  // switched off, the reminder's link is the chat itself, as before
  await turn(false);
  await expect((await messageAbout(page, d.family, "Fee reminder")).getByRole("link", remind)).toHaveAttribute("href", new RegExp(`^https://wa\\.me/91${d.phone}\\?text=`));
  await turn(true);
});

test("10. a family with five claims waiting is asked to wait for the office", async ({ browser }) => {
  const day = await dayFrom(sql, d.tenant, -1);
  for (let n = (await claimsOf(sql, d.family)).length; n < 5; n++) {
    await sql`select pii.parent_claim_payment(${d.mother}, 100, ${day}::date, ${`WAIT${TAG}${n}`}, gen_random_uuid())`;
  }
  const t = token(10);
  await aPayLink(d.mother, t);
  const context = await signedOut(browser);
  const page = await context.newPage();
  await page.goto(`/pay/${t}`);
  await page.getByLabel("Amount you paid").fill("100");
  await page.getByLabel("Date", { exact: true }).fill(day);
  await page.getByLabel(/UTR \/ transaction number/).fill(`SIXTH${TAG}`);
  await page.getByLabel("Screenshot").setInputFiles({ name: "screenshot.png", mimeType: "image/png", buffer: PNG });
  await page.getByRole("button", { name: "Send to the office" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Not sent. The office is still checking the payments you sent earlier.");
  expect(await claimsOf(sql, d.family)).toHaveLength(5);
  await context.close();
});
