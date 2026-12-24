import { createHmac, timingSafeEqual } from "node:crypto";

// The staff session cookie, written by lib/auth.ts and read the same way by proxy.ts before any page renders.
// `base64url(email).expiry.hmac`: the signature is what stops a cookie being edited by hand. Nothing here touches the
// database, so the proxy can turn away a request with no good cookie on its own; the page's requireStaff still looks
// the person up on the staff list (goals/p0-every-page-checks-who-asks.yaml).

export const SESSION_COOKIE = "cs_staff";
export const SESSION_DAYS = 30;
// The parent's session (lib/parent-session.ts, ADR 0147 item 2): signed the same way, under its own name. Here so the
// proxy can read it without importing the database.
export const PARENT_COOKIE = "cs_parent";
// What a parent's cookie is signed for (ADR 0147 item 14): its mac is the hex HMAC-SHA256 under AUTH_SECRET of
// PARENT_PURPOSE + body, where body is `base64url(identity).expiry` exactly as a staff cookie's. A `cs_staff` value
// (signed over body alone) pasted under `cs_parent` therefore fails, and a parent's value under `cs_staff` too.
// Staff cookies are signed as they always were, so no member of staff is signed out.
export const PARENT_PURPOSE = "parent|";

// True only in development and only when asked for. Production never bypasses (auth rule: a
// disabled gate is a ship blocker).
export function devBypass(): boolean {
  return process.env.NODE_ENV === "development" && process.env.AUTH_DEV_BYPASS === "1";
}

/** The site's secret, or a refusal: nothing is signed or marked under an empty key (code audit, 11 Dec). */
export function secret(): string {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error("AUTH_SECRET is missing or too short (32+ chars).");
  return s;
}

function sign(value: string): string {
  return createHmac("sha256", secret()).update(value).digest("hex");
}

/** The cookie's value for this email, good for SESSION_DAYS from `now`. */
export function sessionValue(email: string, now = Date.now()): string {
  const body = `${Buffer.from(email).toString("base64url")}.${now + SESSION_DAYS * 86_400_000}`;
  return `${body}.${sign(body)}`;
}

/** The email a cookie names, or null when it is missing, edited or expired. */
export function sessionEmail(raw: string | undefined, now = Date.now()): string | null {
  return session(raw, now)?.email ?? null;
}

/** When a cookie was signed, or null when it is no good: its expiry is SESSION_DAYS after that moment, and nothing
 *  else in it moves. A password set after it ends that session (`currentStaff`), which is how a reset signs the
 *  person's other browsers out without a session table to keep. */
export function sessionIssued(raw: string | undefined, now = Date.now()): number | null {
  return session(raw, now)?.issued ?? null;
}

function session(raw: string | undefined, now: number): { email: string; issued: number } | null {
  const [email, expiry, mac] = (raw ?? "").split(".");
  if (!email || !expiry || !mac) return null;
  const want = Buffer.from(sign(`${email}.${expiry}`));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  if (Number(expiry) < now) return null;
  return { email: Buffer.from(email, "base64url").toString(), issued: Number(expiry) - SESSION_DAYS * 86_400_000 };
}

/** How long a phone opened by a lasting link stays signed in (ADR 0298): the longest a browser keeps a cookie. */
export const PHONE_DAYS = 400;

/** The `cs_parent` value naming this parent identity ("<parent id>:<phone>", and ":<link id>" when a lasting link opened it), good for
 *  `days` from `now`: `${body}.${mac}` with body = `${base64url(identity)}.${now + days in ms}` and mac signed over
 *  PARENT_PURPOSE + body (above). */
export function parentValue(identity: string, now = Date.now(), days = SESSION_DAYS): string {
  const body = `${Buffer.from(identity).toString("base64url")}.${now + days * 86_400_000}`;
  return `${body}.${sign(PARENT_PURPOSE + body)}`;
}

/** The identity a `cs_parent` value names, or null when it is missing, edited, expired, or not signed for a parent
 *  (a `cs_staff` value is not). Throws, as `sessionEmail` does, when AUTH_SECRET is missing. */
export function parentNamed(raw: string | undefined, now = Date.now()): string | null {
  const [name, expiry, mac] = (raw ?? "").split(".");
  if (!name || !expiry || !mac) return null;
  const want = Buffer.from(sign(`${PARENT_PURPOSE}${name}.${expiry}`));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  if (Number(expiry) < now) return null;
  return Buffer.from(name, "base64url").toString();
}

/** When a good one-time link's `cs_parent` value was signed: its expiry is SESSION_DAYS after that moment. */
export const parentIssued = (raw: string): number => Number(raw.split(".")[1]) - SESSION_DAYS * 86_400_000;

// The office's "see as parent" view (ADR 0172 item 3): `cs_parent_view`, one hour, its own purpose so no other cookie's
// value passes as one nor one of these as another. Identity "<parent id>:<staff email>".
export const VIEW_COOKIE = "cs_parent_view";
export const VIEW_PURPOSE = "view|";
export const VIEW_MINUTES = 60;

/** The `cs_parent_view` value naming this identity, good for VIEW_MINUTES from `now`. */
export function viewValue(identity: string, now = Date.now()): string {
  const body = `${Buffer.from(identity).toString("base64url")}.${now + VIEW_MINUTES * 60_000}`;
  return `${body}.${sign(VIEW_PURPOSE + body)}`;
}

/** The identity a `cs_parent_view` value names, or null when missing, edited, expired or signed for another purpose. */
export function viewNamed(raw: string | undefined, now = Date.now()): string | null {
  const [name, expiry, mac] = (raw ?? "").split(".");
  if (!name || !expiry || !mac) return null;
  const want = Buffer.from(sign(`${VIEW_PURPOSE}${name}.${expiry}`));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  if (Number(expiry) < now) return null;
  return Buffer.from(name, "base64url").toString();
}
