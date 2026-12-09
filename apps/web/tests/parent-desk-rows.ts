/**
 * The parent desk's rows for the School-OS F3 browser tests (the parent's sign-in, SO-parent-home, SO-parent-request;
 * ADR 0147): F2's made-up family and fee account (tests/fee-rows.ts: Riya and Arjun; owed 2,88,500, paid 77,500, balance
 * 2,11,000), whose mother Priya holds the made-up number `d.phone` ("90……01"), and a second made-up family (tag `X<tag>`)
 * whose mother holds `d.other.phone` and whose children the first family's parents must never see. Nothing is ever sent
 * to a real parent (brief rule 3): a test makes its own WhatsApp sign-in link row. Requests and links are deleted again;
 * money never is (fee-rows.ts).
 */
import { createHash, createHmac, randomBytes } from "node:crypto";
import type { Browser, BrowserContext } from "@playwright/test";
import type postgres from "postgres";
import { aFamily, forgetFamily, type FamilyRows } from "./family-rows";
import { aFeeAccount, forgetFees, type FeeRows } from "./fee-rows";

type Sql = postgres.Sql;

export type DeskRows = FeeRows & { mother: string; father: string; other: FamilyRows; otherMother: string };

const parentOf = async (sql: Sql, f: FamilyRows, first: string): Promise<string> =>
  (
    await sql<{ id: string }[]>`
      select p.id from parent p join pii.parent pp on pp.parent_id = p.id
      where p.family_id = ${f.family} and pp.first_name = ${`${first}${f.tag}`}`
  )[0].id;

export async function aDesk(sql: Sql, tag: string): Promise<DeskRows> {
  // A spec run alone on a fresh copy has no school year yet (other specs make k2-rows.ts's): the same row, made only then.
  await sql`
    insert into academic_year (tenant_id, label, starts_on, ends_on)
    select t.id, '2031-32', '2026-01-01', '2032-03-31' from tenant t
    where not exists (
      select 1 from academic_year y where y.tenant_id = t.id and internal.school_day(t.id, now()) between y.starts_on and y.ends_on)
    on conflict (tenant_id, label) do nothing`;
  const fees = await aFeeAccount(sql, tag);
  const other = await aFamily(sql, `X${tag}`);
  return {
    ...fees,
    mother: await parentOf(sql, fees, "Priya"),
    father: await parentOf(sql, fees, "Nikhil"),
    other,
    otherMother: await parentOf(sql, other, "Priya"),
  };
}

/** The masked number the parent's pages show for this phone: six dots and the last four digits. */
export const masked = (phone: string) => `••••••${phone.slice(-4)}`;

/** One WhatsApp sign-in link for this parent and the number it was sent to, as the engine's router makes it (only the
 *  token's sha-256 is kept; 10 minutes) → the token. `used` makes it already spent; `expired` makes it out of time. */
export async function aWaLink(
  sql: Sql,
  tenant: string,
  parent: string,
  phone: string,
  opts: { used?: boolean; expired?: boolean } = {},
): Promise<string> {
  void phone; // a link keeps no phone (ADR 0164 item 8); the argument stays so callers read as before
  const token = randomBytes(32).toString("base64url");
  const made = opts.expired ? sql`now() - interval '20 minutes'` : sql`now()`;
  const ends = opts.expired ? sql`now() - interval '11 minutes'` : sql`now() + interval '10 minutes'`;
  await sql`
    insert into parent_wa_link (tenant_id, parent_id, token_hash, created_at, expires_at, used_at)
    values (${tenant}, ${parent}, ${hashOf(token)}, ${made}, ${ends}, ${opts.used ? sql`now()` : null})`;
  return token;
}

export const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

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

/** What a `cs_parent` cookie names (lib/parent-session.ts `parentIdentity`): "<parent id>:<phone>". */
export const identity = (parent: string, phone: string) => `${parent}:${phone}`;

/** The identity a `cs_parent` cookie's value names (its first part, base64url), or null. */
export const namedBy = (value: string | undefined) =>
  value ? Buffer.from(value.split(".")[0], "base64url").toString() : null;

// The steps project's contexts start with its staff sign-in, even one a test makes itself: start these with no cookie.
const NOBODY = { cookies: [], origins: [] };

/** A browser context with no sign-in at all. */
export const signedOut = (browser: Browser) => browser.newContext({ baseURL: "http://localhost:3100", storageState: NOBODY });

/** A `cs_parent` value naming this identity, signed the way the site signs a parent (lib/session-cookie.ts
 *  `parentValue`: the mac is over "parent|" + body); `as: "staff"` signs it as a `cs_staff` value is (over body alone). */
export function signedValue(named: string, as: "parent" | "staff" = "parent"): string {
  const body = `${Buffer.from(named).toString("base64url")}.${Date.now() + 3_600_000}`;
  const mac = createHmac("sha256", process.env.E2E_AUTH_SECRET!)
    .update((as === "parent" ? "parent|" : "") + body)
    .digest("hex");
  return `${body}.${mac}`;
}

/** A new browser context signed in as this parent on this number, the way the site signs a parent in (`cs_parent`,
 *  `signedValue`). Phone width unless told otherwise. */
export async function parentSignedIn(
  browser: Browser,
  parent: string,
  phone: string,
  viewport: { width: number; height: number } = { width: 390, height: 844 },
): Promise<BrowserContext> {
  const context = await browser.newContext({ baseURL: "http://localhost:3100", viewport, storageState: NOBODY });
  await context.addCookies([
    { name: "cs_parent", value: signedValue(identity(parent, phone)), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" },
  ]);
  return context;
}

export async function forgetDesk(sql: Sql, d: DeskRows): Promise<void> {
  const families = [d.family, d.other.family];
  const parents = sql`select id from parent where family_id in ${sql(families)}`;
  await sql`delete from pii.parent_request where family_id in ${sql(families)}`;
  await sql`delete from parent_wa_link where parent_id in (${parents})`;
  await sql`delete from parent_link where parent_id in (${parents})`;
  await forgetFees(sql, d);
  await forgetFamily(sql, d.other);
}
