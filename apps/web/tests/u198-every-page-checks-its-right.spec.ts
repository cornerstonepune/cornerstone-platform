/**
 * U198 — each person opens only the screens their roles give them (ADR 0198, Nimish 9 Dec 2026: "the consoles for different stakeholders are
 * properly defined with access controls and all sorted"). A switch on Roles and access is the truth for the menu line AND every page and action
 * behind it: lib/page-rights.ts `rightOf` names the right each address needs, and every page and every server action checks it.
 *
 * 1. Read from the files: every page of the console checks the right of its address, and every server action checks it too (tests/page-rights-audit.ts).
 * 2. Signed in as each stakeholder (the office, an educator, a member of staff with only Leave and Claims, and the coordinator), every page of
 *    the console with a fixed address opens for exactly the people whose roles hold its right, and says "Not yours to open" to everyone else.
 * 3. A person without My day (the office) lands on the first line of their rail after sign-in, not on a refusal.
 * Checks only what a person is shown or refused, never layout (CLAUDE.md §4).
 */
import { createHmac } from "node:crypto";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import postgres from "postgres";
import { aClass, aPerson } from "./rows";
import { addressOf, audit } from "./page-rights-audit";
import { rightOf } from "../lib/page-rights";

const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const CLASS = "U198-CLASS";
const PEOPLE = {
  office: { email: "u198-office@cornerstone.test", name: "Access Office", role: "office", classes: [] as string[] },
  educator: { email: "u198-educator@cornerstone.test", name: "Access Educator", role: "educator", classes: [CLASS] },
  other: { email: "u198-other@cornerstone.test", name: "Access Other", role: "profile_approver", classes: [] as string[] },
};

/** Every page of the console with a fixed address (no [segment]), but those every member of staff opens and those that only send on. */
function fixedPages(): string[] {
  const app = path.join(__dirname, "..", "app", "(app)");
  const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(path.join(d, n)).isDirectory() ? walk(path.join(d, n)) : [path.join(d, n)]));
  return walk(app)
    .filter((f) => f.endsWith(`${path.sep}page.tsx`))
    .map(addressOf)
    // /children/register is sent on to Attendance by next.config.ts before its page is reached
    .filter((a) => !a.includes("[") && rightOf(a) !== null && a !== "/children/register")
    .sort();
}

async function rightsOf(role: string): Promise<string[]> {
  const [r] = await sql<{ rights: string[]; work: boolean }[]>`
    select r.rights, coalesce(c.value -> 'roles' = '"all"'::jsonb or c.value -> 'roles' ? r.code, true) as work
    from role r left join config c on c.tenant_id = r.tenant_id and c.key = 'work.on'
    where r.code = ${role} and r.tenant_id = (select id from tenant order by created_at limit 1)`;
  // Work's rights count only while its pilot switch opens Work to the role (ADR 0260, lib/rights.ts)
  return r.work ? r.rights : r.rights.filter((x) => !["work", "events", "playbooks"].includes(x));
}

test.beforeAll(async () => {
  await aClass(sql, CLASS, "G2", ["Ira"]);
  for (const p of Object.values(PEOPLE)) {
    const { id } = await aPerson(sql, { ...p, subjects: [] });
    // a school-wide role is held by a grant too, as Roles and access gives it (u174)
    await sql`insert into staff_role_grant (tenant_id, staff_id, role_code, valid_from, granted_by)
              select tenant_id, id, ${p.role}, current_date - 1, 'u198' from staff s
              where s.id = ${id} and ${p.role} <> 'educator'
                and not exists (select from staff_role_grant g where g.staff_id = s.id and g.role_code = ${p.role} and g.valid_to is null)`;
  }
});
test.afterAll(async () => {
  await sql.end();
});

/** Signed in as the site signs one in (u174). */
async function as(browser: Browser, email: string) {
  const body = `${Buffer.from(email).toString("base64url")}.${Date.now() + 3_600_000}`;
  const mac = createHmac("sha256", process.env.E2E_AUTH_SECRET!).update(body).digest("hex");
  const context = await browser.newContext({ baseURL: "http://localhost:3100", viewport: { width: 1440, height: 900 } });
  await context.addCookies([{ name: "cs_staff", value: `${body}.${mac}`, domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return { context, page: await context.newPage() };
}

const refusal = (page: Page) => page.getByRole("heading", { name: "Not yours to open" });
// the Office pages (Fees, Daycare, Receipts, Families, Staff, Classes) refuse on the staff reach first, in its own words (ADR 0198 item 3); a
// page the person may open can still say a class is not theirs, which is whose records, not which pages
const notTheirs = (page: Page) => page.getByRole("heading", { name: "Not one of your classes" });

/** Every fixed page, opened by `page`: those whose right `rights` holds open, the rest refuse. Returns what went the other way. */
async function walk(page: Page, rights: readonly string[]): Promise<string[]> {
  const wrong: string[] = [];
  for (const at of fixedPages()) {
    const right = rightOf(at)!;
    // a page refused after its shell has streamed (the console's loading.tsx) is sent on to the refusal by the browser: the first load is
    // then aborted for the second, which is the answer
    await page.goto(at).catch((e: Error) => {
      if (!e.message.includes("ERR_ABORTED")) throw e;
    });
    await page.waitForLoadState("networkidle");
    // My day is everyone's landing: a person without it is sent on to their own first line (test 3), which is its refusal
    if (at === "/my-day" && !rights.includes(right)) {
      if (new URL(page.url()).pathname === at) wrong.push(`${at} (needs ${right}): stayed`);
      continue;
    }
    const holds = rights.includes(right);
    const refused = (await refusal(page).isVisible()) || (!holds && (await notTheirs(page).isVisible()));
    if (refused === holds) wrong.push(`${at} (needs ${right}): ${refused ? "refused" : "opened"}`);
  }
  return wrong;
}

test("1. every page and every server action of the console checks the right of its address", { tag: "@core" }, () => {
  expect(audit().map((f) => `${f.file}: ${f.problem}`)).toEqual([]);
});

for (const [who, person] of Object.entries(PEOPLE))
  test(`2. ${who}: every page opens if their roles hold its right, and refuses otherwise`, async ({ browser }) => {
    test.setTimeout(600_000);
    const rights = await rightsOf(person.role);
    const { context, page } = await as(browser, person.email);
    expect(await walk(page, rights)).toEqual([]);
    await context.close();
  });

test("2. the coordinator opens every page", async ({ page }) => {
  test.setTimeout(600_000);
  expect(await walk(page, await rightsOf("coordinator"))).toEqual([]);
});

test("3. the office, who has no My day, lands on their first line (Attendance) and not on a refusal", async ({ browser }) => {
  const { context, page } = await as(browser, PEOPLE.office.email);
  await page.goto("/");
  await page.waitForURL((u) => u.pathname === "/attendance");
  await expect(refusal(page)).toHaveCount(0);
  await context.close();
});
