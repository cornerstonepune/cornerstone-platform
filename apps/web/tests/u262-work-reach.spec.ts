/**
 * U262 — Work reach (ADR 0262): staff leave WhatsApp only if the console reaches their phone. Checks, never layout:
 *   1 the "Get alerts on this phone" card walks Allow alerts → Send me a test alert; the device is saved, and a failed test shows plain fixes
 *   2 on an iPhone not yet on the Home Screen the card says how to install; a device already proved by a test shows no card
 *   3 Setup › Staff shows each person's Reach, and the "Not reachable" tag counts and filters
 *   4 Load WhatsApp numbers: a dry run saves nothing; Save applies only the clean lines (a change only when ticked)
 *   5 the Work line in the menu counts what waits, and the count falls when a task is done
 * The phone's push API is replaced in the page (no push service is reached); made-up names, rows tagged per run and taken out after.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aPerson } from "./rows";
import { TEST_STAFF } from "./global-setup";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U262${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
const ENDPOINT = `https://push.example.test/${TAG}`;
let me = "";
let tenant = "";
const people: Record<string, string> = {};

/** A phone whose browser says yes to push: no service is reached; `has` starts it already holding a subscription. */
async function aPhone(page: Page, has: boolean) {
  await page.addInitScript(
    ({ endpoint, has }) => {
      const bytes = (n: number) => new Uint8Array(n).fill(7).buffer;
      const sub = { endpoint, getKey: (k: string) => bytes(k === "p256dh" ? 65 : 16), unsubscribe: async () => true };
      let current: typeof sub | null = has ? sub : null;
      const reg = { pushManager: { getSubscription: async () => current, subscribe: async () => (current = sub) } };
      Object.defineProperty(navigator, "serviceWorker", { value: { register: async () => reg, ready: Promise.resolve(reg) }, configurable: true });
      (window as unknown as { PushManager: unknown }).PushManager = function () {};
      Object.defineProperty(Notification, "permission", { get: () => "default", configurable: true });
    },
    { endpoint: ENDPOINT, has },
  );
}

test.beforeAll(async () => {
  [{ id: me }] = await sql<{ id: string }[]>`select staff_id::text as id from pii.staff where email = ${TEST_STAFF.email}`;
  [{ id: tenant }] = await sql<{ id: string }[]>`select tenant_id::text as id from staff where id = ${me}`;
  for (const [key, name] of [["asha", `Asha Almond ${TAG}`], ["ravi", `Ravi Rowan ${TAG}`], ["farah", `Farah Fennel ${TAG}`], ["gita", `Gita Gourd ${TAG}`]]) {
    people[key] = (await aPerson(sql, { email: `${TAG.toLowerCase()}-${key}@cornerstone.test`, name, role: "educator" })).id;
  }
});
test.afterAll(async () => {
  await sql`delete from staff_push where endpoint like ${`https://push.example.test/${TAG}%`}`;
  await sql`delete from task where title like ${`${TAG}%`}`;
  await sql`delete from staff_push where staff_id = ${me} and endpoint = ${ENDPOINT}`;
  await sql`update staff set active = false where id = any(${Object.values(people)}::uuid[])`;
  await sql.end();
});

test("1. the card walks Allow alerts, then a test alert; a test no phone took shows plain fixes", async ({ page }) => {
  await aPhone(page, false);
  await page.goto("/my-day?show=onme");
  const card = page.getByRole("region", { name: "Get alerts on this phone" });
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Allow alerts" }).click();
  await expect(card.getByRole("button", { name: "Send me a test alert" })).toBeVisible();
  const [row] = await sql<{ staff_id: string }[]>`select staff_id::text from staff_push where endpoint = ${ENDPOINT}`;
  expect(row?.staff_id).toBe(me);
  await card.getByRole("button", { name: "Send me a test alert" }).click();
  // the test engine has no push keys: it says so in words, and the fixes follow
  await expect(card.getByRole("status")).toContainText("not switched on");
  await expect(card.locator("[data-fixes]")).toContainText("Turn on notifications for Cornerstone");
  await expect(card.locator("[data-fixes]")).toContainText("Home Screen");
});

test("2. an iPhone not on the Home Screen is told how; a proved device shows no card", async ({ page, browser }) => {
  const iphone = await browser.newContext({ storageState: await page.context().storageState(), userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148" });
  const p = await iphone.newPage();
  await p.addInitScript(() => delete (window as unknown as { PushManager?: unknown }).PushManager);
  await p.goto("/my-day?show=onme");
  await expect(p.getByRole("region", { name: "Get alerts on this phone" })).toContainText("Share › Add to Home Screen");
  await iphone.close();

  await sql`update staff_push set alert_ok_at = now() where endpoint = ${ENDPOINT}`;
  await aPhone(page, true);
  await page.goto("/my-day?show=onme");
  await expect(page.locator("[data-on-me]")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("region", { name: "Get alerts on this phone" })).toHaveCount(0);
});

test("3. Staff shows each person's Reach, and Not reachable counts and filters", async ({ page }) => {
  await sql`update pii.staff set phone = '+919123400002', phone_ok_at = now() where staff_id = ${people.asha}`;
  await sql`insert into staff_push (tenant_id, staff_id, endpoint, p256dh, auth, alert_ok_at) values (${tenant}, ${people.ravi}, ${`https://push.example.test/${TAG}-ravi`}, ${"B".repeat(87)}, ${"a".repeat(22)}, now())`;
  await page.goto(`/setup/staff?q=${TAG}`);
  const table = page.getByRole("table", { name: "Staff" });
  await expect(table.getByRole("row", { name: new RegExp(`Asha Almond ${TAG}`) })).toContainText("WhatsApp yes");
  await expect(table.getByRole("row", { name: new RegExp(`Ravi Rowan ${TAG}`) })).toContainText("test confirmed");
  await expect(table.getByRole("row", { name: new RegExp(`Farah Fennel ${TAG}`) })).toContainText("No WhatsApp number");
  const tag = page.getByRole("link", { name: /Not reachable/ });
  await expect(tag).toContainText("2"); // Farah and Gita
  await tag.click();
  await expect(page).toHaveURL(/reach=not/);
  await expect(table.getByRole("row", { name: new RegExp(`Farah Fennel ${TAG}`) })).toBeVisible();
  await expect(table.getByRole("row", { name: new RegExp(`Asha Almond ${TAG}`) })).toHaveCount(0);
});

test("4. a sheet's dry run saves nothing; Save applies only the clean lines", async ({ page }) => {
  await sql`update pii.staff set phone = null, phone_ok_at = null where staff_id = any(${[people.farah, people.gita]}::uuid[])`;
  await sql`update pii.staff set phone = '+919123400002' where staff_id = ${people.asha}`;
  await page.goto("/setup/staff");
  await page.getByRole("button", { name: "Load WhatsApp numbers" }).click();
  const dialog = page.getByRole("dialog", { name: "Load WhatsApp numbers" });
  const sheet = [`Farah  fennel ${TAG}\t98765 43210`, `Asha Almond ${TAG}\t98765 43211`, `Gita Gourd ${TAG}\t12345`, `Nobody Here ${TAG}\t98765 43212`].join("\n");
  await dialog.getByRole("textbox").fill(sheet);
  await dialog.getByRole("button", { name: "Check the sheet" }).click();
  const plan = dialog.locator("[data-numbers-plan]");
  await expect(plan.locator('[data-status="new"]')).toHaveCount(1);
  await expect(plan.locator('[data-status="change"]')).toContainText("Change from +919123400002");
  await expect(plan.locator('[data-status="bad_number"]')).toContainText("Not a mobile number");
  await expect(plan.locator('[data-status="no_match"]')).toContainText("No one on the staff list");
  const kept = async (id: string) => (await sql<{ phone: string | null }[]>`select phone from pii.staff where staff_id = ${id}`)[0].phone;
  expect(await kept(people.farah)).toBeNull(); // nothing is saved before Save
  await dialog.getByRole("button", { name: "Save 1 number", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("Saved 1 number");
  expect(await kept(people.farah)).toBe("+919876543210");
  expect(await kept(people.asha)).toBe("+919123400002"); // a change waits for a yes
  expect(await kept(people.gita)).toBeNull();
});

test("5. the Work line counts what waits and the count falls when a task is done", async ({ page }) => {
  const due = (await sql<{ d: string }[]>`select (now() at time zone 'Asia/Kolkata')::date::text as d`)[0].d;
  const ids = await sql<{ id: string }[]>`
    insert into task (tenant_id, title, owner_id, asked_by, due_on) values
      (${tenant}, ${`${TAG} late one`}, ${me}, ${me}, ${due}::date - 2), (${tenant}, ${`${TAG} today one`}, ${me}, ${me}, ${due}::date)
    returning id::text`;
  const count = async () => {
    await page.goto("/my-day");
    const badge = page.locator('nav[data-rail] [data-testid="work-waiting"]');
    await expect(badge).toBeVisible();
    return Number(await badge.getAttribute("data-n"));
  };
  const before = await count();
  expect(before).toBeGreaterThanOrEqual(2);
  await sql`update task set state = 'done', done_at = now() where id = ${ids[0].id}`;
  expect(await count()).toBe(before - 1);
});
