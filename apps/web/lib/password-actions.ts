"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireStaff, startSession } from "./auth";
import { siteUrl } from "./site-url";
import { mailConfigured, sendMail } from "./mail";
import { passwordProblem, setPassword } from "./password";
import { askedTooOften, emailFor, LINK_COOKIE, makeLink, recordAsk, sayMail, spend, tokenHash } from "./password-links";
import { staffList } from "./queries";
import { fill, template } from "./templates";

// Setting your own password: the three things a person does (goals/auth-email-password.yaml) — ask for a link when
// the password is forgotten, set a new one from the link, and change the one you have. The pages are under /login,
// which is the only part of the site a request with no session reaches (proxy.ts).

/** Staff password links keep their old fallback (the request's own address) when the site's name is not set, so a
 *  missing setting never stops a reset; the office's parent links refuse instead (lib/site-url.ts). */
function from(head: Headers): string {
  const named = siteUrl();
  if (named) return named;
  const host = head.get("host") ?? "localhost";
  const proto = head.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

function address(head: Headers): string {
  return head.get("x-forwarded-for")?.split(",")[0]?.trim() || head.get("x-real-ip") || "unknown";
}

/** Today's words, the seed of the templates `staff_first_password.email` and `staff_reset_password.email` (ADR 0258); used only
 *  while the school has no such template yet, so a missing row never stops a reset. */
function seeded(link: string, purpose: "reset" | "first", minutes: string): { subject: string; body: string } {
  const why =
    purpose === "first"
      ? "You have been added to the Cornerstone assessment site as staff. Set your password here:"
      : "Someone asked to set a new password for your Cornerstone assessment account. Set it here:";
  const body = [
    why,
    "",
    link,
    "",
    `The link works once and runs out in ${minutes}.`,
    "If you did not ask for this, nothing has changed: ignore this email and tell the educator coordinator.",
    "",
    "Cornerstone assessment — staff only",
  ].join("\n");
  return { subject: purpose === "first" ? "Set your Cornerstone password" : "Set a new Cornerstone password", body };
}

/** The email's subject and words: the school's template, filled with the link and how long it works. */
async function words(site: string, token: string, purpose: "reset" | "first", minutes: string): Promise<{ subject: string; body: string }> {
  const link = `${site}/login/link?token=${encodeURIComponent(token)}`;
  const t = await template(purpose === "first" ? "staff_first_password.email" : "staff_reset_password.email");
  if (!t) return seeded(link, purpose, minutes);
  const values = { link, minutes };
  return { subject: fill(t.subject ?? "", values), body: fill(t.body, values) };
}

/** Sends the link after the answer has gone back, so a staff email and an email nobody holds take the same time: the
 *  sending itself is what takes long enough to tell them apart. What became of it lands on the link's own row. */
function sendAfterAnswering(to: string, token: string, purpose: "reset" | "first", site: string, minutes: string) {
  after(async () => {
    const { subject, body } = await words(site, token, purpose, minutes);
    const mail = await sendMail(to, subject, body);
    await sayMail(tokenHash(token), mail);
  });
}

export async function askForLink(formData: FormData): Promise<void> {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const head = await headers();
  if (email) {
    // the same statements whichever email was typed, and the sending itself left until after the answer
    const tooOften = await askedTooOften(email, address(head));
    await recordAsk(email, address(head));
    const known = (await staffList()).some((s) => s.email.toLowerCase() === email);
    if (known && !tooOften) {
      const token = await makeLink(email, "reset");
      sendAfterAnswering(email, token, "reset", from(head), "an hour");
    }
  }
  redirect("/login?view=forgot&sent=1");
}

/** The link emailed to a new member of staff, sent as the Staff page adds them. Every function a "use server" module
 *  exports is a door of its own, so this one checks who is asking even though the Staff page already has. Answers false when
 *  this site has no email set up: the sending is after the answer, so only that much is known in time to be said. */
export async function sendFirstLink(email: string): Promise<boolean> {
  await requireStaff();
  const head = await headers();
  const token = await makeLink(email, "first");
  sendAfterAnswering(email, token, "first", from(head), "seven days");
  return mailConfigured();
}

export async function setNewPassword(formData: FormData): Promise<void> {
  const jar = await cookies();
  const token = jar.get(LINK_COOKIE)?.value ?? "";
  const email = await emailFor(token);
  if (!email) redirect("/login?view=new-password&error=gone");
  const password = String(formData.get("password") ?? "");
  if (password !== String(formData.get("again") ?? "")) redirect("/login?view=new-password&error=match");
  const problem = await passwordProblem(password, email);
  if (problem) redirect(`/login?view=new-password&problem=${encodeURIComponent(problem)}`);
  await spend(token);
  // ends every session of theirs open anywhere, this link's own among them, before a new one is given out
  await setPassword(email, password);
  jar.delete(LINK_COOKIE);
  await startSession(email);
  redirect("/my-day");
}
