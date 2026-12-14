/**
 * U165, hidden — SO-care's Pay page holds the money, privacy and access rules (ticket #1136; ADR 0159 item 6, ADR 0169):
 *   a another family's lines and claims never show; a claim lands on the signed-in parent's own family; signed out, the
 *     page and its action open nothing
 *   b a claim never moves the balance: no fee_payment, the account and what is due now unchanged
 *   c the screenshot is kept private, named by the claim's screenshot id alone, outside git; the id never reaches a page or
 *     a response, the parent's own or another family's
 * Made-up rows only (tests/pay-rows.ts).
 */
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { parentSignedIn, signedOut } from "../parent-desk-rows";
import { aPay, claimsOf, dayFrom, forgetPay, PNG, type PayRows } from "../pay-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U165H${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const REPO = path.resolve(__dirname, "../../../..");
let d: PayRows;

async function send(page: Page, reference: string, amount = "40000") {
  await page.getByLabel("Amount you paid").fill(amount);
  await page.getByLabel("Date", { exact: true }).fill(await dayFrom(sql, d.tenant, -1));
  await page.getByLabel(/UTR \/ transaction number/).fill(reference);
  await page.getByLabel("Screenshot").setInputFiles({ name: "screenshot.png", mimeType: "image/png", buffer: PNG });
  await page.getByRole("button", { name: "Send to the office" }).click();
  await expect(page.getByText(/^Sent\./)).toBeVisible();
}

const account = async (family: string) =>
  (await sql<{ owed: string; paid: string; balance: string }[]>`
    select owed::text, paid::text, balance::text from fee_account where family_id = ${family}`)[0];

test.beforeAll(async () => {
  d = await aPay(sql, TAG);
});
test.afterAll(async () => {
  await forgetPay(sql, d);
  await sql.end();
});

test("a. another family's lines and claims never show; a claim lands on the parent's own family; signed out opens nothing", async ({ browser }) => {
  const out = await signedOut(browser);
  const stranger = await out.newPage();
  await stranger.goto("/parent/pay");
  await expect(stranger).toHaveURL(/\/login\/parent/);
  await out.close();

  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/pay");
  const html = await page.content();
  for (const theirs of [d.otherReference, `ArjunX${TAG}`, "₹30,000"]) expect(html).not.toContain(theirs);

  const before = (await claimsOf(sql, d.other.family)).length;
  const reference = `A${TAG}`;
  await send(page, reference);
  const mine = (await claimsOf(sql, d.family)).filter((c) => c.reference === reference);
  expect(mine).toHaveLength(1);
  expect(mine[0].parent_id).toBe(d.mother);
  expect(await claimsOf(sql, d.other.family)).toHaveLength(before);
  await context.close();
});

test("b. a claim never moves the balance", async ({ browser }) => {
  const was = await account(d.family);
  const [{ n: payments }] = await sql<{ n: number }[]>`select count(*)::int as n from fee_payment where family_id = ${d.family}`;
  const [{ due }] = await sql<{ due: string }[]>`select due_now::text as due from pii.parent_account(${d.mother})`;
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto("/parent/pay");
  await send(page, `B${TAG}`, "45000");
  expect(await account(d.family)).toEqual(was);
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from fee_payment where family_id = ${d.family}`;
  expect(n).toBe(payments);
  const [{ due: now }] = await sql<{ due: string }[]>`select due_now::text as due from pii.parent_account(${d.mother})`;
  expect(now).toBe(due);
  await page.goto("/parent/pay");
  await expect(page.getByRole("main").getByText(/Due now\s*₹40,000/)).toBeVisible();
  await context.close();
});

test("c. the screenshot is kept private, by its id alone, and the id reaches no page or response", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  const bodies: string[] = [];
  page.on("response", async (r) => {
    try {
      bodies.push(await r.text());
    } catch {
      // a redirect or a stream has no body to read
    }
  });
  await page.goto("/parent/pay");
  const reference = `C${TAG}`;
  await send(page, reference);
  const [claim] = (await claimsOf(sql, d.family)).filter((c) => c.reference === reference);
  const id = claim.screenshot_id;

  // kept on the engine's disk, named by the id alone, never in git
  const folder = path.join(REPO, "data", "claims");
  const kept = readdirSync(folder).filter((f) => f.startsWith(id));
  expect(kept).toHaveLength(1);
  expect(kept[0]).toMatch(new RegExp(`^${id}\\.(jpg|png|webp|heic|pdf)$`));
  expect(execFileSync("git", ["check-ignore", path.join("data", "claims", kept[0])], { cwd: REPO }).toString().trim()).not.toBe("");

  await page.goto("/parent/pay");
  await page.waitForLoadState("networkidle");
  expect(await page.content()).not.toContain(id);
  for (const b of bodies) expect(b).not.toContain(id);
  await context.close();

  // the other family's mother sees nothing of it
  const theirs = await parentSignedIn(browser, d.otherMother, d.other.phone);
  const other = await theirs.newPage();
  await other.goto("/parent/pay");
  const html = await other.content();
  for (const mine of [id, reference, `Arjun${TAG}`, "₹40,000"]) expect(html).not.toContain(mine);
  await theirs.close();
});
