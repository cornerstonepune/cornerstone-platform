// The parent's session (ADR 0147 item 2; ADR 0145 item 2): a one-time link sent in WhatsApp is swapped, on opening, for
// the parent's own cookie `cs_parent`, signed exactly as `cs_staff` (lib/session-cookie.ts `sessionValue`/`sessionEmail`),
// naming "<parent id>:<phone>". Each request finds the parent again by that phone (`pii.parent_by_phone`) and signs in
// nobody unless it still gives the same parent: a number the school takes away or gives to someone else ends the session.

export { PARENT_COOKIE } from "./session-cookie";

export type Parent = { id: string; phone: string };

/** What a `cs_parent` cookie names: "<parent id>:<phone>". Fixed: the browser tests sign cookies the same way. */
export function parentIdentity(p: Parent): string {
  return `${p.id}:${p.phone}`;
}

/** The phone as a parent's page shows it: six dots and the last four digits ("9012345601" → "••••••5601"). */
export function maskedPhone(phone: string): string {
  void phone;
  throw new Error("not implemented");
}

/** Spends a WhatsApp sign-in link in ONE statement: the `parent_wa_link` row whose `token_hash` is the token's sha-256,
 *  unused, unexpired, and whose `pii.parent_by_phone(tenant_id, phone)` is still its `parent_id`, gets `used_at = now()`
 *  → that parent and phone. Anything else (no token, unknown, used, run out, the number now nobody's or someone else's)
 *  → null, and nothing changes. */
export async function openWaLink(token: string): Promise<Parent | null> {
  void token;
  throw new Error("not implemented");
}

/** The signed-in parent: the cookie's "<id>:<phone>", kept only while `pii.parent_by_phone(<tenant>, phone)` is that id;
 *  else null (no cookie, edited, expired, or the number now nobody's or another parent's). */
export async function currentParent(): Promise<Parent | null> {
  throw new Error("not implemented");
}

/** The signed-in parent, or a redirect to `/login/parent` when there is none. Every parent page and action calls it first. */
export async function requireParent(): Promise<Parent> {
  throw new Error("not implemented");
}

/** Sets the `cs_parent` cookie for this parent (httpOnly, sameSite lax, path "/", `SESSION_DAYS` long, secure in production). */
export async function startParentSession(p: Parent): Promise<void> {
  void p;
  throw new Error("not implemented");
}

/** Deletes the `cs_parent` cookie. */
export async function endParentSession(): Promise<void> {
  throw new Error("not implemented");
}
