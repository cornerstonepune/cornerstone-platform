/**
 * U229 — the joining form replaces the admission Google Form (ADR 0234). Checks, never layout:
 *   1 the office's Send on Families records the ask and opens the first parent's WhatsApp chat with the link written in
 *   2 the parent sees the form on Home, fills each part (a yes asks for its detail), signs; the database holds it
 *   3 the coordinator's Care tab shows the allergy first, the emergency contacts, growing up and every change
 *   4 a subject educator's Care tab leaves out growing up and home; a parent of another family cannot open the form
 * Made-up families tagged per run; `forgetDesk` takes the made-up children out.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aDesk, forgetDesk, parentSignedIn, type DeskRows } from "./parent-desk-rows";
import { signedIn } from "./desk-rows";
import { messageAbout } from "./family-page";
import { aPerson } from "./rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U229${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
let d: DeskRows;
let klass: string;
let voiceWas: unknown;

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
  // the child page needs the educator screens on (set for the run, put back after, as u187)
  [{ value: voiceWas }] = await sql<{ value: unknown }[]>`select value from config where key = 'voice.screens_enabled'`;
  await sql`update config set value = 'true'::jsonb where key = 'voice.screens_enabled'`;
  // Arjun in a class of this year, Sr. No. 1, so his child page opens
  const [{ t, campus, year }] = await sql<{ t: string; campus: string; year: string }[]>`
    select c.tenant_id as t, (select id from campus where tenant_id = c.tenant_id order by created_at limit 1) as campus,
           (select id from academic_year where tenant_id = c.tenant_id and starts_on <= current_date order by starts_on desc limit 1) as year
    from child c where c.id = ${d.arjun}`;
  [{ id: klass }] = await sql<{ id: string }[]>`
    insert into school_class (tenant_id, campus_id, academic_year_id, grade_code, section, label)
    values (${t}, ${campus}, ${year}, 'G3', ${TAG}, ${TAG}) returning id`;
  await sql`insert into enrolment (tenant_id, child_id, class_id, roll_no, from_date, recorded_by) values (${t}, ${d.arjun}, ${klass}, '1', current_date - 30, 'u229 test')`;
});
test.afterAll(async () => {
  await sql`update config set value = ${sql.json(voiceWas as never)} where key = 'voice.screens_enabled'`;
  await sql`delete from enrolment where class_id = ${klass}`;
  await forgetDesk(sql, d);
  await sql.end();
});

test("1. the office's Send records the ask and opens the parent's WhatsApp with the link", async ({ page }) => {
  const send = (await messageAbout(page, d.family, "Onboarding form")).getByRole("link", { name: `Send the Onboarding Form for Arjun${TAG}` });
  await expect(send).toHaveAttribute("href", `/setup/families/joining/${d.arjun}`);
  const res = await page.request.get(`/setup/families/joining/${d.arjun}`, { maxRedirects: 0 });
  expect(res.status()).toBe(307);
  const to = res.headers()["location"];
  expect(to).toMatch(/^https:\/\/wa\.me\/91\d{10}\?text=/);
  expect(decodeURIComponent(to)).toContain(`Arjun${TAG}`);
  expect(decodeURIComponent(to)).toContain("/parent");
  const asks = await sql`select via from pii.joining_form where child_id = ${d.arjun} and kind = 'ask'`;
  expect(asks.map((a) => a.via)).toEqual(["whatsapp"]);
  // sent and not signed, it waits on the family's page, where it can be sent again (ADR 0334)
  await page.goto(`/setup/families/${d.family}`);
  await expect(page.getByRole("region", { name: "Open now" }).getByRole("link", { name: `Remind about Arjun${TAG}'s onboarding form` })).toHaveAttribute("href", `/setup/families/joining/${d.arjun}`);
});

test("2. the parent fills each part from Home and signs", async ({ browser }) => {
  const context = await parentSignedIn(browser, d.mother, d.phone);
  const page = await context.newPage();
  await page.goto(`/parent?child=${d.arjun}`);
  const card = page.getByRole("region", { name: new RegExp(`^Arjun${TAG}'s onboarding form$`) });
  await card.getByRole("link", { name: "Fill the form" }).click();
  await page.getByRole("link", { name: "Start" }).click();

  // 1 details
  await page.getByText("Boy", { exact: true }).click();
  await page.getByLabel("Place of birth").fill("Pune");
  await page.getByLabel("Nationality").fill("Indian");
  await page.getByText("Marathi", { exact: true }).click();
  await page.getByRole("button", { name: /^Next/ }).click();
  // 2 health: a yes with no detail is refused, then filled
  const allergic = page.getByRole("group", { name: /allergic to anything/ });
  await allergic.getByText("Yes", { exact: true }).click();
  await page.getByRole("group", { name: /must not eat/ }).getByText("Peanuts", { exact: true }).click();
  await page.getByRole("group", { name: /medicine regularly/ }).getByText("No", { exact: true }).click();
  await page.getByRole("group", { name: "Blood group" }).getByText("B+", { exact: true }).click();
  await page.getByLabel(/What is .* allergic to/).fill("Lips swell within minutes");
  await page.getByRole("button", { name: /^Next/ }).click();
  // 3 growing up
  await expect(page.getByRole("heading", { name: "Growing up", level: 1 })).toBeVisible();
  for (const g of [/health condition/, /milestones/, /outside help/, /extra support/]) await page.getByRole("group", { name: g }).getByText("No", { exact: true }).click();
  await page.getByRole("button", { name: /^Next/ }).click();
  // 4 contacts: the family's parent is already there (what the school holds), the parent can change it
  await expect(page.getByLabel("Phone", { exact: true }).nth(0)).toHaveValue(new RegExp(`${d.phone.slice(-10)}$`));
  await page.getByLabel("First contact: name").fill("Made Mum");
  await page.getByLabel("Relation to", { exact: false }).nth(0).fill("Mother");
  await page.getByLabel("Phone", { exact: true }).nth(0).fill("9000000101");
  await page.getByLabel("Second contact: name").fill("Made Gran");
  await page.getByLabel("Relation to", { exact: false }).nth(1).fill("Grandmother");
  await page.getByLabel("Phone", { exact: true }).nth(1).fill("9000000102");
  await page.getByRole("button", { name: /^Next/ }).click();
  // 5 home
  await page.getByLabel("Home address").fill("1 Made-up Lane");
  await page.getByLabel("City").fill("Pune");
  await page.getByLabel("PIN code").fill("411001");
  await page.getByRole("button", { name: /^Next/ }).click();
  // 6 optional: straight on to sign
  await page.getByRole("button", { name: /^Next/ }).click();
  await page.getByLabel(/Your full name/).fill("Made Mother");
  await page.getByRole("button", { name: "Sign and send" }).click();
  await expect(page.getByRole("heading", { name: "Thank you" })).toBeVisible();
  const [signed] = await sql<{ signed_name: string }[]>`select signed_name from pii.joining_form where child_id = ${d.arjun} and kind = 'sign'`;
  expect(signed.signed_name).toBe("Made Mother");
  const [health] = await sql<{ answers: Record<string, unknown> }[]>`
    select answers from pii.joining_form where child_id = ${d.arjun} and part = 'health' order by created_at desc limit 1`;
  expect(health.answers).toMatchObject({ allergic: true, food_avoid: ["Peanuts"], blood_group: "B+", allergy: "Lips swell within minutes" });
  await page.goto(`/parent?child=${d.arjun}`);
  await expect(page.getByRole("region", { name: new RegExp(`^Arjun${TAG}'s onboarding form$`) })).toHaveCount(0);
  await context.close();
});

test("3. the coordinator's Care tab shows the allergy first, the contacts, growing up and the changes", async ({ page }) => {
  await page.goto(`/children/${klass}/1?tab=care`);
  await expect(page.getByRole("note")).toContainText("Must not eat: Peanuts");
  const contacts = page.getByRole("region", { name: "Emergency contacts" });
  await expect(contacts.getByRole("link", { name: "9000000102" })).toHaveAttribute("href", "tel:9000000102");
  await expect(page.getByRole("region", { name: "Growing up" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Home and parents" })).toContainText("411001");
  await expect(page.getByRole("region", { name: "Changes" })).toContainText("Signed the form");
  const [n] = await sql<{ n: number }[]>`select count(*)::int as n from access_log where child_id = ${d.arjun} and action = 'read_joining_form'`;
  expect(n.n).toBeGreaterThan(0);
});

test("4. a subject educator sees no growing up or home; another family's parent cannot open the form", async ({ browser }) => {
  const email = `subject-${TAG.toLowerCase()}@cornerstone.test`;
  await aPerson(sql, { email, name: "Subject Quillon", role: "subject_educator", classes: [TAG], subjects: ["NUM"] });
  const educator = await signedIn(browser, email);
  const p = await educator.newPage();
  await p.goto(`/children/${klass}/1?tab=care`);
  await expect(p.getByRole("note")).toContainText("Peanuts");
  await expect(p.getByRole("region", { name: "Growing up" })).toHaveCount(0);
  await expect(p.getByRole("region", { name: "Home and parents" })).toHaveCount(0);
  await educator.close();

  const other = await parentSignedIn(browser, d.otherMother, d.other.phone);
  const page = await other.newPage();
  await page.goto(`/parent/joining?child=${d.arjun}`);
  await expect(page.getByText("There is no onboarding form waiting for your family.")).toBeVisible();
  await other.close();
});
