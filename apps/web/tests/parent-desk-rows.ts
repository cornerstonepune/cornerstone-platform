/**
 * The parent desk's rows for the School-OS F3 browser tests (SO-parent-home, SO-parent-request, SO-requests; ADR 0145):
 * F2's made-up family and fee account (tests/fee-rows.ts: Riya and Arjun; owed 2,88,500, paid 77,500, balance 2,11,000)
 * with an email for the mother, and a second made-up family (tag `X<tag>`) whose children the first family's parents must
 * never see. Every email ends `@parents.test`: nothing is ever sent to a real parent (brief rule 3). Requests and sign-in
 * links are deleted again; money never is (fee-rows.ts).
 */
import { createHmac } from "node:crypto";
import type { Browser, BrowserContext } from "@playwright/test";
import type postgres from "postgres";
import { aFamily, forgetFamily, type FamilyRows } from "./family-rows";
import { aFeeAccount, forgetFees, type FeeRows } from "./fee-rows";

type Sql = postgres.Sql;

export type DeskRows = FeeRows & { mother: string; email: string; other: FamilyRows; otherMother: string; otherEmail: string };

async function mother(sql: Sql, f: FamilyRows, email: string): Promise<string> {
  const [{ id }] = await sql<{ id: string }[]>`
    select p.id from parent p join pii.parent pp on pp.parent_id = p.id
    where p.family_id = ${f.family} and pp.first_name = ${`Priya${f.tag}`}`;
  await sql`update pii.parent set email = ${email} where parent_id = ${id}`;
  return id;
}

export async function aDesk(sql: Sql, tag: string): Promise<DeskRows> {
  const fees = await aFeeAccount(sql, tag);
  const other = await aFamily(sql, `X${tag}`);
  const email = `priya-${tag.toLowerCase()}@parents.test`;
  const otherEmail = `priya-x${tag.toLowerCase()}@parents.test`;
  return { ...fees, email, mother: await mother(sql, fees, email), other, otherEmail, otherMother: await mother(sql, other, otherEmail) };
}

/** One request, filed through the door the site and the engine use (`pii.file_parent_request`) → its id. */
export async function aRequest(
  sql: Sql,
  parent: string,
  kind: "absence" | "concern" | "grievance",
  body: string,
  child: string | null = null,
  from: string | null = null,
  to: string | null = null,
): Promise<string> {
  const [{ id }] = await sql<{ id: string }[]>`
    select pii.file_parent_request(${parent}, ${child}, ${kind}, ${body}, ${from}::date, ${to}::date, 'page') as id`;
  return id;
}

/** A new browser context signed in as the parent with this email, the way the site signs a parent in (`cs_parent`, signed
 *  as `cs_staff` is: lib/session-cookie.ts). Phone width unless told otherwise. */
export async function parentSignedIn(
  browser: Browser,
  email: string,
  viewport: { width: number; height: number } = { width: 390, height: 844 },
): Promise<BrowserContext> {
  const body = `${Buffer.from(email).toString("base64url")}.${Date.now() + 3_600_000}`;
  const mac = createHmac("sha256", process.env.E2E_AUTH_SECRET!).update(body).digest("hex");
  const context = await browser.newContext({ baseURL: "http://localhost:3100", viewport });
  await context.addCookies([
    { name: "cs_parent", value: `${body}.${mac}`, domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" },
  ]);
  return context;
}

export async function forgetDesk(sql: Sql, d: DeskRows): Promise<void> {
  const families = [d.family, d.other.family];
  await sql`delete from pii.parent_request where family_id in ${sql(families)}`;
  await sql`delete from parent_link where parent_id in (select id from parent where family_id in ${sql(families)})`;
  await forgetFees(sql, d);
  await forgetFamily(sql, d.other);
}
