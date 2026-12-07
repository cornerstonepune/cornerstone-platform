// The parent's session (ADR 0147 items 2, 14; ADR 0145 item 2): a one-time link sent in WhatsApp is swapped, when the
// parent PRESSES "Open my family's page" (never on merely opening the link: WhatsApp and scanners fetch links for a
// preview), for the parent's own cookie `cs_parent`, signed for a parent (lib/session-cookie.ts `parentValue` /
// `parentNamed`), naming "<parent id>:<phone>". Each request finds the parent again by that phone (`pii.parent_by_phone`) and signs in
// nobody unless it still gives the same parent: a number the school takes away or gives to someone else ends the session.

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sql, TENANT_SLUG } from "./db";
import { tokenHash } from "./password-links";
import { PARENT_COOKIE, parentNamed, parentValue, SESSION_DAYS } from "./session-cookie";

export { PARENT_COOKIE };

/** Holds the link's token between opening it and pressing the button (app/login/parent/open/route.ts sets it,
 *  app/login/parent/actions.ts `openParentPage` spends and deletes it): httpOnly, path "/login/parent", sameSite lax,
 *  secure in production, PARENT_LINK_MINUTES long. */
export const PARENT_LINK_COOKIE = "cs_parentlink";
export const PARENT_LINK_MINUTES = 10;

export type Parent = { id: string; phone: string };

/** What a `cs_parent` cookie names: "<parent id>:<phone>". Fixed: the browser tests sign cookies the same way. */
export function parentIdentity(p: Parent): string {
  return `${p.id}:${p.phone}`;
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

/** The signed-in parent (the cookie read with `parentNamed`, never `sessionEmail`): the cookie's "<id>:<phone>", kept only while `pii.parent_by_phone(<tenant>, phone)` is that id;
 *  else null (no cookie, edited, expired, or the number now nobody's or another parent's). */
export async function currentParent(): Promise<Parent | null> {
  let named: string | null = null;
  try {
    named = parentNamed((await cookies()).get(PARENT_COOKIE)?.value);
  } catch {
    return null; // no AUTH_SECRET: nobody can be signed in
  }
  const at = named ? named.indexOf(":") : -1;
  if (!named || at < 1) return null;
  const id = named.slice(0, at);
  const phone = named.slice(at + 1);
  const [row] = await sql<{ id: string | null }[]>`
    select pii.parent_by_phone((select id from tenant where slug = ${TENANT_SLUG}), ${phone}) as id`;
  return row?.id === id ? { id, phone } : null;
}

/** The signed-in parent, or a redirect to `/login/parent` when there is none. Every parent page and action calls it first. */
export async function requireParent(): Promise<Parent> {
  const me = await currentParent();
  if (me) return me;
  redirect("/login/parent");
}

/** Sets the `cs_parent` cookie for this parent, its value `parentValue(parentIdentity(p))` (httpOnly, sameSite lax, path "/", `SESSION_DAYS` long, secure in production). */
export async function startParentSession(p: Parent): Promise<void> {
  (await cookies()).set(PARENT_COOKIE, parentValue(parentIdentity(p)), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
}

/** Deletes the `cs_parent` cookie. */
export async function endParentSession(): Promise<void> {
  (await cookies()).delete(PARENT_COOKIE);
}
