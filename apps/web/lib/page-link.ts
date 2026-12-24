// A parent's lasting link (ADR 0298): one per parent, the same each time the office takes it, until the office cancels it or the parent's
// phone changes. Its key is worked out from the site's secret, the parent and how many of their links were closed before, so it is kept
// nowhere: the database holds only its sha-256.

import { createHmac, randomBytes, randomInt } from "node:crypto";
import { sql, TENANT_SLUG } from "./db";
import { KEY_CHARS, KEY_LENGTH } from "./page-link-shape";
import type { Parent } from "./parent-session";
import { tokenHash } from "./password-links";
import { secret } from "./session-cookie";
import { siteUrl } from "./site-url";

/** Holds an asking phone's secret and code ("<secret>.<code>") while the parent sends the code from WhatsApp: httpOnly, path /login/parent. */
export const ASK_COOKIE = "cs_parentask";
export const ASK_MINUTES = 15;

function keyFor(parent: string, closed: number): string {
  const mac = createHmac("sha256", secret()).update(`parent-page|${parent}|${closed}`).digest();
  return Array.from(mac.subarray(0, KEY_LENGTH), (b) => KEY_CHARS[b % KEY_CHARS.length]).join("");
}

/** "Shah Mehta" → "shah-mehta"; a name with no Latin letters → "family". */
const inAddress = (name: string | null) =>
  (name ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30).replace(/-+$/, "") || "family";

/** The parent's link, ready to send, stamped as sent by `actor`; null when the school has no number that gives this parent back. The
 *  caller has checked who is asking; with nobody signed in (the engine's door, ADR 0300) it says the parent's family itself, since the
 *  parent table shows its rows to staff only. */
export async function lastingLink(parent: string, actor: string, family: string | null = null): Promise<string | null> {
  const site = siteUrl();
  if (!site) return null;
  const [row] = await sql<{ name: string | null; closed: number }[]>`
    select pii.family_name(f.id) as name,
           (select count(*)::int from parent_wa_link w where w.parent_id = ${parent} and w.expires_at is null and w.used_at is not null) as closed
    from (select coalesce(${family}::uuid, (select p.family_id from parent p where p.id = ${parent}
                                              and p.tenant_id = (select id from tenant where slug = ${TENANT_SLUG}))) as id) f
    where f.id is not null`;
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

/** Who a lasting link is for, read without opening it, and whether this phone is checked first (ADR 0299); null when it opens nothing. */
export async function pageLinkFor(key: string): Promise<{ parent: string; end: string; checked: boolean } | null> {
  if (!key) return null;
  const [row] = await sql<{ parent_id: string; number_end: string; checked: boolean }[]>`
    select parent_id, number_end, checked from pii.page_link(${tokenHash(key)})`;
  return row ? { parent: row.parent_id, end: row.number_end, checked: row.checked } : null;
}

/** Opens a lasting link: the first phone, any phone while the check is off, or the one whose ask the parent's WhatsApp confirmed. Null, and nothing changes, otherwise. */
export async function openPageLink(key: string, ask: string | undefined): Promise<Parent | null> {
  if (!key) return null;
  const [row] = await sql<{ link_id: string; parent_id: string; phone: string }[]>`
    select link_id, parent_id, phone from pii.open_page_link(${tokenHash(key)}, ${ask ? tokenHash(ask.split(".")[0]) : null})`;
  return row ? { id: row.parent_id, phone: row.phone, link: row.link_id } : null;
}

/** A new ask for this phone → the ASK_COOKIE's value, or null when the link takes none (closed, or never opened: it needs none). */
export async function askToOpen(key: string): Promise<string | null> {
  const mine = randomBytes(24).toString("base64url");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const [row] = await sql<{ ok: boolean }[]>`select pii.ask_page_link(${tokenHash(key)}, ${tokenHash(mine)}, ${code}) as ok`;
  return row?.ok ? `${mine}.${code}` : null;
}

/** Whether the parent's WhatsApp has confirmed this phone's ask. */
export async function confirmed(key: string, ask: string): Promise<boolean> {
  if (!key || !ask) return false;
  const [row] = await sql<{ yes: boolean }[]>`select pii.page_link_confirmed(${tokenHash(key)}, ${tokenHash(ask.split(".")[0])}) as yes`;
  return row?.yes === true;
}

/** The school's WhatsApp chat with this ask's message written in, or null when the school has set no number. The engine reads the code by
 *  these words (engine/desk/page_code.py). */
export async function codeChat(ask: string): Promise<string | null> {
  const [row] = await sql<{ n: string | null }[]>`
    select value #>> '{}' as n from config where key = 'parent.whatsapp_number' and tenant_id = (select id from tenant where slug = ${TENANT_SLUG})`;
  if (!row?.n) return null;
  return `https://wa.me/${row.n}?text=${encodeURIComponent(`Please open my family's page on this phone too. Code ${ask.split(".")[1]}`)}`;
}

/** The parents of a family who hold a lasting link that opens, for the office's Cancel. */
export const liveLinks = (family: string) => sql<{ parent: string }[]>`
  select w.parent_id::text as parent from parent_wa_link w join parent p on p.id = w.parent_id
  where p.family_id = ${family} and w.expires_at is null and w.used_at is null`;
