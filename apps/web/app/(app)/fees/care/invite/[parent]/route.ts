import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { lastingLink } from "@/lib/page-link";
import { namesMayShow, school } from "@/lib/queries-coordinator";
import { requireRight } from "@/lib/rights";
import { onSite, siteUrl } from "@/lib/site-url";
import { bookingMonth } from "../../data";
import { inviteCard, inviteText, tellFamilies } from "../../tell";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A parent's daycare and clubs message, one press from their family's page and from the lists that lead to it (ADRs 0280, 0338): staff holding `care` and `families`. Takes that parent's lasting link
 *  (lib/page-link.ts, ADR 0298: the same one each time until the office cancels it) and opens their chat with the message written in. Nothing is
 *  sent from here: the office presses send in WhatsApp. No number, no words or no site name: the family's page says so. */
export async function GET(req: Request, { params }: { params: Promise<{ parent: string }> }) {
  const me = await requireStaff();
  if (!(await requireRight("care")) || !(await requireRight("families")) || !(await namesMayShow())) return new Response("Not yours to open.", { status: 403 });
  const { parent } = await params;
  if (!UUID.test(parent)) return new NextResponse(null, { status: 404 });
  const asked = new URL(req.url).searchParams.get("month") ?? "";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : await bookingMonth();
  const card = await inviteCard(month);
  const [who] = await sql<{ first: string; phone: string | null; family: string }[]>`
    select pp.first_name as first, pp.phone, p.family_id::text as family from parent p join pii.parent pp on pp.parent_id = p.id where p.id = ${parent}::uuid and p.tenant_id = ${school()}`;
  const back = NextResponse.redirect(onSite(who ? `/setup/families/${who.family}?care_refused=nolink` : `/fees/care?month=${month}&refused=nolink`, req), 307);
  const digits = (who?.phone ?? "").replace(/\D/g, "");
  if (!who || !siteUrl() || !card || digits.length < 10) return back;
  const [family] = await tellFamilies(month, card.opens, me.email, parent);
  if (!family) return back;
  // null: a number two parents share opens the page for one of them only
  const link = await lastingLink(parent, me.email);
  if (!link) return back;
  const text = inviteText(card, month, who.first, family.kids, link);
  const res = NextResponse.redirect(`https://wa.me/${digits.length === 10 ? `91${digits}` : digits}?text=${encodeURIComponent(text)}`, 307);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
