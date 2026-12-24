// A parent's lasting link (ADR 0298): one per parent, the same each time the office takes it, until the office cancels it or the parent's
// phone changes. Its key is worked out from the site's secret, the parent and how many of their links were closed before, so it is kept
// nowhere: the database holds only its sha-256.

import { createHmac } from "node:crypto";
import { sql, TENANT_SLUG } from "./db";
import { KEY_CHARS, KEY_LENGTH } from "./page-link-shape";
import type { Parent } from "./parent-session";
import { tokenHash } from "./password-links";
import { secret } from "./session-cookie";
import { siteUrl } from "./site-url";

function keyFor(parent: string, closed: number): string {
  const mac = createHmac("sha256", secret()).update(`parent-page|${parent}|${closed}`).digest();
  return Array.from(mac.subarray(0, KEY_LENGTH), (b) => KEY_CHARS[b % KEY_CHARS.length]).join("");
}

/** "Shah Mehta" → "shah-mehta"; a name with no Latin letters → "family". */
const inAddress = (name: string | null) =>
  (name ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30).replace(/-+$/, "") || "family";

/** The parent's link, ready to send, stamped as sent by `actor`; null when the school has no number that gives this parent back. The
 *  caller has checked who is asking. */
export async function lastingLink(parent: string, actor: string): Promise<string | null> {
  const site = siteUrl();
  if (!site) return null;
  const [row] = await sql<{ name: string | null; closed: number }[]>`
    select pii.family_name(p.family_id) as name,
           (select count(*)::int from parent_wa_link w where w.parent_id = p.id and w.expires_at is null and w.used_at is not null) as closed
    from parent p where p.id = ${parent} and p.tenant_id = (select id from tenant where slug = ${TENANT_SLUG})`;
  if (!row) return null;
  const key = keyFor(parent, row.closed);
  try {
    await sql`select pii.office_page_link((select id from tenant where slug = ${TENANT_SLUG}), ${parent}, ${tokenHash(key)}, ${actor})`;
  } catch (e) {
    // a number two parents share opens the page for one of them only: the function refuses the other
    if (e instanceof Error && /has no number the school can send a link to/.test(e.message)) return null;
    throw e;
  }
  return `${site}/parent/${inAddress(row.name)}-${key}`;
}

/** Who a lasting link is for, read without opening it; null when it opens nothing. */
export async function pageLinkFor(key: string): Promise<{ parent: string; end: string } | null> {
  if (!key) return null;
  const [row] = await sql<{ parent_id: string; number_end: string }[]>`
    select parent_id, number_end from pii.page_link(${tokenHash(key)})`;
  return row ? { parent: row.parent_id, end: row.number_end } : null;
}

/** Opens a lasting link, on any phone. Null, and nothing changes, once it is closed. */
export async function openPageLink(key: string): Promise<Parent | null> {
  if (!key) return null;
  const [row] = await sql<{ link_id: string; parent_id: string; phone: string }[]>`
    select link_id, parent_id, phone from pii.open_page_link(${tokenHash(key)})`;
  return row ? { id: row.parent_id, phone: row.phone, link: row.link_id } : null;
}

/** The parents of a family who hold a lasting link that opens, for the office's Cancel. */
export const liveLinks = (family: string) => sql<{ parent: string }[]>`
  select w.parent_id::text as parent from parent_wa_link w join parent p on p.id = w.parent_id
  where p.family_id = ${family} and w.expires_at is null and w.used_at is null`;
