"use server";

import { cookies } from "next/headers";
import { mustHold } from "@/lib/rights";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { EngineDown, engineSend } from "@/lib/engine";
import type { Said } from "@/lib/grants";
import { lastingLink } from "@/lib/page-link";
import { siteUrl } from "@/lib/site-url";
import { maskedPhone } from "@/lib/parent-session";
import { namesMayShow, school } from "@/lib/queries-coordinator";
import { VIEW_COOKIE, VIEW_MINUTES, viewValue } from "@/lib/session-cookie";
import { nextYear } from "../data";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
// The engine answers a refusal with a text, or a list of {msg} when the request itself was malformed.
const detailText = (body: { detail?: unknown } | null) => {
  const d = body?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d) && typeof d[0]?.msg === "string") return d[0].msg as string;
  return "That could not be saved.";
};
const no = (said: string): Said => ({ ok: false, said });

/** The office corrects a child's programme for next year, with the reason. Checked here, on the server, first: hiding the button is not the check.
 *  The correction is the office's, and the child's open line on the exceptions list is dealt with by it. */
export async function correctNextYear(_before: Said, form: FormData): Promise<Said> {
  const me = await requireStaff();
  await mustHold("families");
  if (!(await namesMayShow())) return no("Only the office can correct a programme.");
  const child = text(form, "child");
  const grade = text(form, "grade");
  const campus = text(form, "campus");
  const why = text(form, "why");
  const daycare = form.get("daycare") === "on";
  if (!why) return no("Say the reason: the office's correction always has one.");
  if (!UUID.test(child) || !UUID.test(campus)) return no("This child has no programme for next year yet.");
  const [offered] = await sql<{ grade: string; campus: string; ok: boolean; daycareOk: boolean }[]>`
    select (select name from grade where tenant_id = ${school()} and code = ${grade}) as grade, (select name from campus where tenant_id = ${school()} and id = ${campus}) as campus,
           exists (select 1 from programme_word where tenant_id = ${school()} and grade_code = ${grade} and campus_id = ${campus}) as ok,
           exists (select 1 from programme_word where tenant_id = ${school()} and daycare) as "daycareOk"`;
  if (!offered.ok) return no(`${offered.grade ?? grade} is not offered at ${offered.campus ?? "that campus"}.`);
  if (daycare && !offered.daycareOk) return no("Daycare is not offered.");
  const next = await nextYear();
  if (!next) return no("This child has no programme for next year yet.");
  // The engine moves the programme and reprices the year's fee in one transaction (ADR 0178).
  let res: Response;
  try {
    res = await engineSend("/fees/reprice", { actor: me.email, child_id: child, year_label: next.label, grade_code: grade, campus_id: campus, daycare, why });
  } catch (e) {
    if (e instanceof EngineDown) return no(e.message);
    throw e;
  }
  if (res.status === 404) return no("This child has no programme for next year yet.");
  if (!res.ok) return no(res.status < 500 ? detailText(await res.json().catch(() => null)) : "That could not be saved. Nothing was changed.");
  const priced = (await res.json()) as { repriced: boolean; before: string; after: string; agreed?: boolean };
  await sql`
    update pii.family_exception set resolved_at = now(), resolved_by = ${me.email}, resolved_note = ${why}, updated_at = now()
    where tenant_id = ${school()} and child_id = ${child} and resolved_at is null
      and reason in ('daycare_only', 'top_grade', 'unknown_programme', 'two_grades', 'no_campus')`;
  revalidatePath("/setup/families", "layout");
  return { ok: true, said: priced.repriced ? `Saved. ${next.label} fee repriced: ${priced.before} → ${priced.after}.` : priced.agreed ? `Saved as the office's. The agreed ${next.label} fee stays: change it on Fees if the new grade should change it.` : "Saved as the office's." };
}

/** The office opens a parent's page read-only (ADR 0172): the parent must be in this family and school, with a phone that
 *  `pii.parent_by_phone` gives back to them. Sets `cs_parent_view` for an hour and goes to `/parent`. */
export async function seeAsParent(form: FormData): Promise<void> {
  await mustHold("families");
  const me = await requireStaff();
  if (!(await namesMayShow())) redirect("/setup/families");
  const family = text(form, "family");
  const parent = text(form, "parent");
  if (!UUID.test(family) || !UUID.test(parent)) redirect("/setup/families");
  const [ok] = await sql<{ id: string | null }[]>`
    select pii.parent_by_phone(pp.tenant_id, pp.phone) as id
    from parent p join pii.parent pp on pp.parent_id = p.id
    where p.id = ${parent} and p.family_id = ${family} and p.tenant_id = ${school()} and pp.phone is not null`;
  if (ok?.id !== parent) redirect(`/setup/families/${family}`);
  (await cookies()).set(VIEW_COOKIE, viewValue(`${parent}:${me.email}`), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: VIEW_MINUTES * 60,
  });
  redirect("/parent");
}

/** What the page shows after "Copy sign-in link": the link once (never kept, never in an address), or why not. */
export type MadeLink = { ok: true; link: string; to: string; parent: string } | { ok: false; said: string } | null;

/** The office takes a parent's own link to send (ADR 0298, lib/page-link.ts): it does not run out, and it is the same one each time until
 *  the office cancels it. Refused for a parent not of this school or with no number the school still gives back. */
export async function makeSignInLink(_before: MadeLink, form: FormData): Promise<MadeLink> {
  await mustHold("families");
  const me = await requireStaff();
  if (!(await namesMayShow())) return { ok: false, said: "Only the office can make a sign-in link." };
  const family = text(form, "family");
  const parent = text(form, "parent");
  if (!UUID.test(family) || !UUID.test(parent)) return { ok: false, said: "This parent has no number to send a link to." };
  const [who] = await sql<{ phone: string; first: string }[]>`
    select pp.phone, pp.first_name as first from parent p join pii.parent pp on pp.parent_id = p.id
    where p.id = ${parent} and p.family_id = ${family} and p.tenant_id = ${school()} and pp.phone is not null`;
  if (!who) return { ok: false, said: "This parent has no number to send a link to." };
  if (!siteUrl()) return { ok: false, said: "The site's address is not set (NEXT_PUBLIC_SITE_URL), so no link can be made." };
  const link = await lastingLink(parent, me.email);
  if (!link) return { ok: false, said: "This parent has no number the school can send a link to." };
  return { ok: true, link, to: maskedPhone(who.phone), parent: who.first };
}

/** The office cancels a parent's link (ADR 0298): it opens nothing any more, and every phone signed in as that parent is signed out. */
export async function cancelLink(_before: Said, form: FormData): Promise<Said> {
  await mustHold("families");
  const me = await requireStaff();
  if (!(await namesMayShow())) return no("Only the office can cancel a link.");
  const parent = text(form, "parent");
  if (!UUID.test(parent)) return no("That parent was not found. Nothing was cancelled.");
  await sql`select pii.close_page_links(${school()}, ${parent}, ${me.email})`;
  revalidatePath("/setup/families", "layout");
  return { ok: true, said: "Cancelled. The old link opens nothing, and their phones are signed out." };
}

/** The office adds a child's missing birthday (ADR 0248 item 1), through `pii.office_add_birthday` only: it fills a missing
 *  birthday, never changes one on record. Without a birthday the child has no age band, so no daycare rate. */
export async function addBirthday(_before: Said, form: FormData): Promise<Said> {
  const me = await requireStaff();
  await mustHold("families");
  if (!(await namesMayShow())) return no("Only the office can add a birthday.");
  const child = text(form, "child");
  const birthday = text(form, "birthday");
  if (!UUID.test(child)) return no("That child was not found. Nothing was saved.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthday)) return no("Pick the date of birth. Nothing was saved.");
  try {
    await sql`select pii.office_add_birthday(${school()}, ${child}, ${birthday}::date, ${me.email})`;
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "23505") return no("This child already has a birthday on record. Nothing was changed.");
    if (code === "22008" || code === "22007") return no("That date is not an age a child at the school can be. Nothing was saved.");
    if (code === "42501") return no("That child was not found. Nothing was saved.");
    throw e;
  }
  revalidatePath("/setup/families", "layout");
  return { ok: true, said: "Birthday saved. Daycare can be booked now." };
}

/** The office raises a ticket for a parent (ADR 0308), through `pii.raise_request` only: the same typed ticket the parent's own form makes, so its
 *  type says who answers and by when. An absence of "all" is one request a child, as the parent's form does it. Nothing is sent to anyone outside
 *  the school. Saved: the family's Tickets and messages, the new one on top. Refused: why, beside the form, with every word kept. */
export async function raiseTicket(_before: Said, form: FormData): Promise<Said> {
  const me = await requireStaff();
  await mustHold("families");
  await mustHold("tickets");
  if (!(await namesMayShow())) return no("Only the office can raise a ticket for a parent.");
  const [family, parent, child, type] = [text(form, "family"), text(form, "parent"), text(form, "child"), text(form, "type")];
  const body = text(form, "body").slice(0, 2000);
  if (!UUID.test(family) || !UUID.test(parent)) return no("This family has no parent on record to raise a ticket for.");
  if (!/^[a-z][a-z0-9_]{0,39}$/.test(type)) return no("Choose what it is about. Nothing was raised.");
  if (!body) return no("Write what they said. Nothing was raised.");
  const day = (name: string) => (type === "absence" && /^\d{4}-\d{2}-\d{2}$/.test(text(form, name)) ? text(form, name) : null);
  const [from, to] = [day("from"), day("to")];
  if (type === "absence" && (!from || !to || to < from)) return no("Give the first and the last day of the absence. Nothing was raised.");
  // the parent is of the family this page is about: the database checks the school and the child
  const [mine] = await sql<{ kids: string[] }[]>`
    select array(select fc.child_id::text from family_child fc join child c on c.id = fc.child_id and c.active where fc.family_id = p.family_id order by fc.child_id) as kids
    from parent p where p.id = ${parent} and p.family_id = ${family} and p.tenant_id = ${school()}`;
  if (!mine) return no("That parent is not of this family. Nothing was raised.");
  const children: (string | null)[] = UUID.test(child) ? [child] : type === "absence" ? mine.kids : mine.kids.length === 1 ? mine.kids : [null];
  if (type === "absence" && !children.length) return no("This family has no child in the school record. Nothing was raised.");
  let raised: string;
  try {
    // one statement: an absence of two children is both or neither
    const rows = await sql<{ id: string }[]>`
      select pii.raise_request(${parent}, c, ${type}, ${body}, ${from}::date, ${to}::date, ${me.email})::text as id from unnest(${children}::uuid[]) c`;
    raised = rows[0].id;
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "42501" || code === "23514" || code === "22008" || code === "22007") return no("That could not be raised. Check the child and the days. Nothing was raised.");
    throw e;
  }
  revalidatePath("/setup/families", "layout");
  redirect(`/setup/families/${family}?tab=tickets&raised=${raised}`);
}
