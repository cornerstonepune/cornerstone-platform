/**
 * U162 hidden — SO-class-desk (ADR 0150 item 4, ADR 0147 items 15 and 17): who may see and do what on Parents' tickets.
 *   1 a shared link to another class's chat shows the refusal and none of its words; the engine read only its labels
 *   2 no phone number, in any form, on the queue or an open ticket
 *   3 "Put in class" is the coordinator's: absent for an educator, and the coordinator's own form posted by an educator is
 *     refused and changes no label; the coordinator puts a chat with no class in a class
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { chatsNow, chatwootCalls, COORDINATOR, deskRows, EDUCATOR, freshChats, LABEL_A, MINE, NOBODYS, PHONE, signedIn, THEIRS } from "../desk-rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const digitsOnly = (s: string) => s.replace(/\D/g, "");

test.beforeAll(async () => {
  await deskRows(sql);
});
test.beforeEach(async () => {
  await freshChats();
});
test.afterAll(async () => {
  await sql.end();
});

test("1. another class's chat, opened by its link, is refused and shows none of its words", async ({ browser }) => {
  const context = await signedIn(browser, EDUCATOR.email);
  const page = await context.newPage();
  await page.goto(`/children/parents?t=${THEIRS}`);
  await expect(page.getByText("This ticket is not from a class you teach today: nothing is shown.")).toBeVisible();
  await expect(page.getByText("Words for the other class only")).toHaveCount(0);
  await expect(page.getByText("Gus Goat's father")).toHaveCount(0);
  const read = (await chatwootCalls()).filter((c) => c.path.startsWith(`/conversations/${THEIRS}`));
  expect(read.map((c) => `${c.method} ${c.path}`)).toEqual([`GET /conversations/${THEIRS}/labels`]);
  await context.close();
});

test("2. no phone number anywhere on the queue or an open ticket", async ({ browser }) => {
  for (const [email, addresses] of [
    [EDUCATOR.email, ["/children/parents?show=all", `/children/parents?t=${MINE}`]],
    [COORDINATOR.email, ["/children/parents?show=all", `/children/parents?t=${NOBODYS}`]],
  ] as const) {
    const context = await signedIn(browser, email);
    const page = await context.newPage();
    for (const at of addresses) {
      await page.goto(at);
      await expect(page.getByText("Finn Fox's mother").first()).toBeVisible();
      expect(digitsOnly(await page.content())).not.toContain(PHONE);
    }
    await context.close();
  }
});

test("3. Put in class is the coordinator's alone", async ({ browser }) => {
  const coordinator = await signedIn(browser, COORDINATOR.email);
  const cp = await coordinator.newPage();
  await cp.goto(`/children/parents?t=${NOBODYS}`);
  await expect(cp.getByText("The fee receipt never came")).toBeVisible();
  const form = cp.locator("form").filter({ has: cp.getByRole("button", { name: "Put in class" }) });
  await expect(form).toHaveCount(1);
  await form.getByRole("combobox").selectOption(LABEL_A);
  // the coordinator's form, as the browser would post it, kept to be posted by an educator
  const fields = await form.evaluate((f) => [...new FormData(f as HTMLFormElement).entries()].map(([k, v]) => [k, String(v)] as [string, string]));

  const educator = await signedIn(browser, EDUCATOR.email);
  const ep = await educator.newPage();
  await ep.goto(`/children/parents?t=${MINE}`);
  await expect(ep.getByText("Will Finn need to make up the worksheet?").first()).toBeVisible();
  await expect(ep.getByRole("button", { name: "Put in class" })).toHaveCount(0);
  await ep.request.post(`/children/parents?t=${NOBODYS}`, { multipart: Object.fromEntries(fields), maxRedirects: 0 }).catch(() => null);
  expect((await chatsNow()).find((c) => c.id === NOBODYS)?.labels).toEqual(["grievance"]);
  expect((await chatwootCalls()).filter((c) => c.method === "POST" && c.path === `/conversations/${NOBODYS}/labels`)).toEqual([]);
  await educator.close();

  await form.getByRole("button", { name: "Put in class" }).click();
  await expect.poll(async () => (await chatsNow()).find((c) => c.id === NOBODYS)?.labels).toEqual(["grievance", LABEL_A]);
  await coordinator.close();
});
