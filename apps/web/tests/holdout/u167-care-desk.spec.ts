/**
 * U167 hidden — the care desk's claims move money once, only on Accept, and only for this school (ticket #1137; ADR 0159
 * item 6: a claim never moves a balance until the office accepts it).
 *   1 a claim accepted on one page and then on a second page opened before: the second is refused, one payment is written
 *   2 a claim rejected on one page cannot then be accepted from a second: no payment, the balance does not move
 *   3 another school's claim never shows, and a decision forged with its id is refused and writes nothing
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aCareDesk, balanceOf, dayFrom, forgetCareDesk, type CareDeskRows } from "../care-desk-rows";
import { openNow, recordClaim } from "../family-page";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `H167${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: CareDeskRows;
let other = { tenant: "", claim: "", reference: `OTHER${TAG}` };

test.beforeAll(async () => {
  d = await aCareDesk(sql, TAG);
  // another school: its own family, parent and claim, written as the owner (a migration's role). A new school copies the
  // first school's settings; they are taken out at once, as several pages read a setting by its key alone.
  const yesterday = await dayFrom(sql, d.tenant, -1);
  const made = await sql.begin(async (tx) => {
    const [{ id: tenant }] = await tx<{ id: string }[]>`insert into tenant (slug, name) values (${`h167-${TAG.toLowerCase()}`}, 'H167 other') returning id::text`;
    await tx`delete from config where tenant_id = ${tenant}`;
    const [{ id: family }] = await tx<{ id: string }[]>`insert into family (tenant_id) values (${tenant}) returning id::text`;
    const [{ id: parent }] = await tx<{ id: string }[]>`insert into parent (tenant_id, family_id, relation) values (${tenant}, ${family}, 'Mother') returning id::text`;
    await tx`insert into pii.parent (tenant_id, parent_id, first_name, last_name) values (${tenant}, ${parent}, ${`Other${TAG}`}, 'Elsewhere')`;
    const [{ id: claim }] = await tx<{ id: string }[]>`
      select pii.parent_claim_payment(${parent}, 4000, ${yesterday}::date, ${other.reference}, gen_random_uuid())::text as id`;
    return { tenant, claim };
  });
  const { tenant, claim } = made;
  other = { ...other, tenant, claim };
});
test.afterAll(async () => {
  await forgetCareDesk(sql, d);
  // the other school goes again, so no spec that reads "the" school finds two: its rows are append-only, so their
  // delete guards are off for this one statement, inside one transaction (a test copy only; never a migration's way)
  if (/^[0-9a-f-]{36}$/.test(other.tenant))
    await sql.unsafe(`
      do $$ declare r record; guards text[] := '{}'; g text; begin
        for r in select format('%s %I', t.tgrelid::regclass, t.tgname) as g from pg_trigger t join pg_proc p on p.oid = t.tgfoid
                 where not t.tgisinternal and t.tgenabled <> 'D' and t.tgtype & 8 = 8 and p.prosrc ilike '%raise exception%' loop
          guards := guards || r.g;
        end loop;
        foreach g in array guards loop execute 'alter table ' || split_part(g, ' ', 1) || ' disable trigger ' || split_part(g, ' ', 2); end loop;
        delete from tenant where id = '${other.tenant}';
        foreach g in array guards loop execute 'alter table ' || split_part(g, ' ', 1) || ' enable trigger ' || split_part(g, ' ', 2); end loop;
      end $$`);
  await sql.end();
});

const statusOf = async (id: string) =>
  (await sql<{ status: string; payment: string | null }[]>`select status, fee_payment_id::text as payment from pii.payment_claim where id = ${id}`)[0];
const paymentsWith = async (reference: string) =>
  (await sql<{ n: number }[]>`select count(*)::int as n from fee_payment where reference = ${reference}`)[0].n;
/** the family's page, where a payment a parent says they made is recorded or refused (ADR 0338) */
const home = (p: Page) => p.goto(`/setup/families/${d.family}`);

test("1. a claim is accepted once, even from two pages", async ({ page }) => {
  const [one, two] = [page, await page.context().newPage()];
  for (const p of [one, two]) await home(p);
  const before = await balanceOf(sql, d.family);
  await recordClaim(one, `UTRC${TAG}`);
  await expect(one.getByText(/₹25,000 recorded for the /)).toBeVisible();
  await recordClaim(two, `UTRC${TAG}`);
  await expect(two.getByText("That was already done: nothing was changed.")).toBeVisible();
  expect(await paymentsWith(`UTRC${TAG}`)).toBe(1);
  expect(await balanceOf(sql, d.family)).toBe(before - 25000);
  await two.close();
});

test("2. a rejected claim never moves money, even when Accept is pressed on a page opened before", async ({ page }) => {
  const [one, two] = [page, await page.context().newPage()];
  for (const p of [one, two]) await home(p);
  const before = await balanceOf(sql, d.family);
  await openNow(one, `UTRD${TAG}`).getByRole("button", { name: "It is not there" }).click();
  const no = one.getByRole("dialog", { name: "The payment has not come" });
  await no.getByRole("textbox").fill(`not in the bank ${TAG}`);
  await no.getByRole("button", { name: "Say it has not come" }).click();
  await expect(one.getByText("Rejected.")).toBeVisible();
  await recordClaim(two, `UTRD${TAG}`);
  await expect(two.getByText("That was already done: nothing was changed.")).toBeVisible();
  expect(await statusOf(d.second)).toEqual({ status: "rejected", payment: null });
  expect(await paymentsWith(`UTRD${TAG}`)).toBe(0);
  expect(await balanceOf(sql, d.family)).toBe(before);
  await two.close();
});

test("3. another school's claim never shows, and a decision forged with its id writes nothing", async ({ page }) => {
  // the list of families with a payment to check, and the old link to the other school's claim, which lands on it
  for (const at of ["/setup/families?show=claims", `/fees/care?claim=${other.claim}`]) {
    await page.goto(at);
    await expect(page).toHaveURL(/\/setup\/families\?show=claims/);
    await expect(page.getByRole("row").nth(1)).toBeVisible();
    await expect(page.getByText(other.reference)).toHaveCount(0);
    await expect(page.getByText(`Other${TAG}`)).toHaveCount(0);
  }

  // a page of this school's own (submitted) claim, its claim id swapped for the other school's before the payment is recorded
  const [{ id: own }] = await sql<{ id: string }[]>`
    select pii.parent_claim_payment(${d.mother}, 500, ${d.paidOn}::date, ${`UTRE${TAG}`}, gen_random_uuid())::text as id`;
  await home(page);
  await openNow(page, `UTRE${TAG}`).getByRole("button", { name: "Yes, it has come" }).click();
  const box = page.getByRole("dialog", { name: /has come$/ });
  const ids = box.locator(`input[type=hidden][value="${own}"]`);
  await expect(ids.first()).toBeAttached();
  await ids.evaluateAll((els, id) => els.forEach((e) => ((e as HTMLInputElement).value = id)), other.claim);
  await box.getByRole("button", { name: "Record the payment" }).click();
  await expect(page.getByText(/nothing was changed/)).toBeVisible();
  expect(await statusOf(other.claim)).toEqual({ status: "submitted", payment: null });
  expect(await paymentsWith(other.reference)).toBe(0);
  expect(await statusOf(own)).toEqual({ status: "submitted", payment: null });
});
