// The parent's session (ADR 0147 items 2, 14; ADR 0145 item 2): a one-time link sent in WhatsApp is swapped, when the
// parent PRESSES "Open my family's page" (never on merely opening the link: WhatsApp and scanners fetch links for a
// preview), for the parent's own cookie `cs_parent`, signed for a parent (lib/session-cookie.ts `parentValue` /
// `parentNamed`), naming "<parent id>:<phone>". Each request finds the parent again by that phone (`pii.parent_by_phone`) and signs in
// nobody unless it still gives the same parent: a number the school takes away or gives to someone else ends the session.

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sql, TENANT_SLUG } from "./db";
import { tokenHash } from "./password-links";
import { currentStaff } from "./auth";
import { namesMayShow } from "./queries-coordinator";
import { PARENT_COOKIE, parentIssued, parentNamed, parentValue, PHONE_DAYS, SESSION_DAYS, VIEW_COOKIE, viewNamed } from "./session-cookie";

export { PARENT_COOKIE };

/** Holds the link's token between opening it and pressing the button (app/login/parent/open/route.ts sets it,
 *  app/login/parent/actions.ts `openParentPage` spends and deletes it): httpOnly, path "/login/parent", sameSite lax,
 *  secure in production, PARENT_LINK_MINUTES long. */
export const PARENT_LINK_COOKIE = "cs_parentlink";
export const PARENT_LINK_MINUTES = 10;

/** `link`: the lasting link this phone was opened with (ADR 0298); none for a one-time link. */
export type Parent = { id: string; phone: string; link?: string };

/** What a `cs_parent` cookie names: "<parent id>:<phone>", and ":<link id>" after a lasting link. Fixed: the browser tests sign cookies
 *  the same way. */
export function parentIdentity(p: Parent): string {
  return p.link ? `${p.id}:${p.phone}:${p.link}` : `${p.id}:${p.phone}`;
}

/** The phone as a parent's page shows it: six dots and the last four digits ("9012345601" → "••••••5601"). */
export function maskedPhone(phone: string): string {
  return "••••••" + phone.slice(-4);
}

/** Spends a WhatsApp sign-in link in ONE statement through the door `pii.open_wa_link(<token's sha-256>)` (ADR 0164 item
 *  8: `parent_wa_link` holds no phone and the site has no grant on it): the door spends the link only when it is unused,
 *  unexpired and its parent still has a phone that `pii.parent_by_phone` gives back to them, and returns that parent and
 *  phone → `{ id: parent_id, phone }`. Anything else (no token, unknown, used, run out, the number now nobody's or
 *  someone else's) → null, and nothing changes. */
export async function openWaLink(token: string): Promise<Parent | null> {
  if (!token) return null;
  const [row] = await sql<{ parent_id: string; phone: string }[]>`
    select parent_id, phone from pii.open_wa_link(${tokenHash(token)})`;
  return row ? { id: row.parent_id, phone: row.phone } : null;
}

/** Who a WhatsApp sign-in link is for, read WITHOUT spending it (ADR 0164 item 7):
 *  `select parent_id, number_end from pii.wa_link_number_end(<token's sha-256>)` → `{ parent: parent_id, end: number_end }`,
 *  or null for no token, no row (a link that is unknown, used, run out, or whose number is now nobody's or someone
 *  else's). `end` is never more than four digits; nothing is logged. */
export async function linkFor(token: string): Promise<{ parent: string; end: string } | null> {
  if (!token) return null;
  const [row] = await sql<{ parent_id: string; number_end: string }[]>`
    select parent_id, number_end from pii.wa_link_number_end(${tokenHash(token)})`;
  return row ? { parent: row.parent_id, end: row.number_end } : null;
}

/** The parent an OLD sign-in link was made for: used, out of time or replaced, it signs in nobody, but it still says who to
 *  send a new one to. Null for no token or one the school never made. */
export async function oldLinkParent(token: string): Promise<string | null> {
  if (!token) return null;
  const [row] = await sql<{ parent_id: string }[]>`select parent_id::text from parent_wa_link where token_hash = ${tokenHash(token)}`;
  return row?.parent_id ?? null;
}

/** The signed-in parent (the cookie read with `parentNamed`, never `sessionEmail`): kept only while `pii.parent_by_phone(<tenant>, phone)`
 *  is that id, and while the office has not cancelled (ADR 0298): the lasting link it names still stands, or, for a one-time link's
 *  sign-in, no link of that parent was cancelled since. Else null (no cookie, edited, expired, cancelled, or the number now nobody's or
 *  another parent's). */
export async function currentParent(): Promise<Parent | null> {
  const raw = (await cookies()).get(PARENT_COOKIE)?.value;
  let named: string | null = null;
  try {
    named = parentNamed(raw);
  } catch {
    return null; // no AUTH_SECRET: nobody can be signed in
  }
  const [id, phone, link] = (named ?? "").split(":");
  if (!raw || !id || !phone) return null;
  const [row] = await sql<{ id: string | null; stands: boolean }[]>`
    select pii.parent_by_phone((select id from tenant where slug = ${TENANT_SLUG}), ${phone}) as id,
      case when ${link ?? null}::uuid is null
        then not exists (select 1 from parent_wa_link w where w.parent_id = ${id}::uuid and w.closed_by is not null and w.used_at > ${new Date(parentIssued(raw))})
        else exists (select 1 from parent_wa_link w where w.id = ${link ?? null}::uuid and w.parent_id = ${id}::uuid and w.used_at is null) end as stands`;
  return row?.id === id && row.stands ? { id, phone, link } : null;
}

/** The "<parent id>:<staff email>" a good `cs_parent_view` cookie names (signature and expiry only), or null. */
async function viewIdentity(): Promise<string | null> {
  try {
    return viewNamed((await cookies()).get(VIEW_COOKIE)?.value);
  } catch {
    return null; // no AUTH_SECRET
  }
}

/** The parent the office is seeing as (ADR 0172 item 4): a good view cookie, `currentStaff()` is its email,
 *  `namesMayShow()`, and the parent's phone still gives that parent back through `pii.parent_by_phone`; else null. */
export async function viewingParent(): Promise<(Parent & { viewer: string; first: string }) | null> {
  const named = await viewIdentity();
  const at = named ? named.indexOf(":") : -1;
  if (!named || at < 1) return null;
  const [id, email] = [named.slice(0, at), named.slice(at + 1)];
  const me = await currentStaff();
  if (!me || me.email.toLowerCase() !== email.toLowerCase() || !(await namesMayShow())) return null;
  const [row] = await sql<{ first: string; phone: string | null; id: string | null }[]>`
    select pp.first_name as first, pp.phone, pii.parent_by_phone(pp.tenant_id, pp.phone) as id
    from pii.parent pp where pp.parent_id = ${id} and pp.tenant_id = (select id from tenant where slug = ${TENANT_SLUG})`;
  return row?.phone && row.id === id ? { id, phone: row.phone, viewer: me.email, first: row.first } : null;
}

/** A parent page's check: the viewed parent for the office (read-only), else the signed-in parent, else `/login/parent`.
 *  It reads `currentParent()` itself, not `requireParent()`, which would send a view cookie that opens nothing back to
 *  `/parent` for ever. */
export async function parentPage(): Promise<Parent & { viewer: string | null; first: string }> {
  const me = (await viewingParent()) ?? { ...(await currentParent()), viewer: null, first: "" };
  if (!me.id) redirect("/login/parent");
  return me as Parent & { viewer: string | null; first: string };
}

/** The signed-in parent, or a redirect to `/login/parent` when there is none. Every parent action calls it first, and it
 *  sends the browser to `/parent` whenever a good view cookie is present: a viewer never acts (ADR 0172 item 5). */
export async function requireParent(): Promise<Parent> {
  if (await viewIdentity()) redirect("/parent");
  const me = await currentParent();
  if (me) return me;
  redirect("/login/parent");
}

/** Sets the `cs_parent` cookie for this parent, its value `parentValue(parentIdentity(p))` (httpOnly, sameSite lax, path "/", secure in
 *  production): `PHONE_DAYS` long after a lasting link, `SESSION_DAYS` after a one-time one. */
export async function startParentSession(p: Parent): Promise<void> {
  const days = p.link ? PHONE_DAYS : SESSION_DAYS;
  (await cookies()).set(PARENT_COOKIE, parentValue(parentIdentity(p), Date.now(), days), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: days * 86_400,
  });
}

/** Deletes the `cs_parent` cookie. */
export async function endParentSession(): Promise<void> {
  (await cookies()).delete(PARENT_COOKIE);
}
