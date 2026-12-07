// The parent's session (SO-parent-home, ADR 0145 items 1–2): its own cookie, signed exactly as `cs_staff`
// (lib/session-cookie.ts), naming the parent's email. Each request finds the parent again by that email
// (`pii.parent_by_email`), so an email the school changes or gives to a second parent ends the session.

export const PARENT_COOKIE = "cs_parent";

export type Parent = { id: string; email: string };

/** The signed-in parent, found again by the cookie's email through `pii.parent_by_email`, or null (no good cookie, or the email is nobody's or more than one parent's). */
export async function currentParent(): Promise<Parent | null> {
  throw new Error("not implemented");
}

/** The signed-in parent, or a redirect to `/login/parent` when there is none. Every parent page and action calls it first. */
export async function requireParent(): Promise<Parent> {
  throw new Error("not implemented");
}

/** Sets the `cs_parent` cookie for this email (httpOnly, `SESSION_DAYS` long, signed as `cs_staff`). */
export async function startParentSession(email: string): Promise<void> {
  void email;
  throw new Error("not implemented");
}

/** Deletes the `cs_parent` cookie. */
export async function endParentSession(): Promise<void> {
  throw new Error("not implemented");
}
