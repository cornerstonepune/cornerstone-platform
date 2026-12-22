import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { newToken } from "@/lib/password-links";
import { namesMayShow, school } from "@/lib/queries-coordinator";
import { requireRight } from "@/lib/rights";
import { onSite, siteUrl } from "@/lib/site-url";
import { nextMonth } from "../../data";
import { inviteCard, inviteText, tellFamilies } from "../../tell";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One parent's WhatsApp button on Tell parents (ADR 0280): staff holding `care` and `families`. Makes that parent's sign-in link
 *  (`pii.office_wa_link`: once, 48 hours; an earlier unused one closes) and opens their chat with the message written in. Nothing is
 *  sent from here: the office presses send in WhatsApp. No number, no words or no site name: back to the tab, which says so. */
export async function GET(req: Request, { params }: { params: Promise<{ parent: string }> }) {
  const me = await requireStaff();
  if (!(await requireRight("care")) || !(await requireRight("families")) || !(await namesMayShow())) return new Response("Not yours to open.", { status: 403 });
  const { parent } = await params;
  if (!UUID.test(parent)) return new NextResponse(null, { status: 404 });
  const asked = new URL(req.url).searchParams.get("month") ?? "";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : await nextMonth();
  const back = NextResponse.redirect(onSite(`/fees/care?show=tell&month=${month}&refused=nolink`, req), 307);
  const site = siteUrl();
  const card = await inviteCard(month);
  const [who] = await sql<{ first: string; phone: string | null }[]>`
    select pp.first_name as first, pp.phone from parent p join pii.parent pp on pp.parent_id = p.id where p.id = ${parent}::uuid and p.tenant_id = ${school()}`;
  const digits = (who?.phone ?? "").replace(/\D/g, "");
  if (!who || !site || !card || digits.length < 10) return back;
  const [family] = await tellFamilies(month, card.opens, me.email, parent);
  if (!family) return back;
  const { token, hash } = newToken();
  try {
    await sql`select pii.office_wa_link(${school()}, ${parent}, ${hash}, ${me.email})`;
  } catch (e) {
    // a number two parents share opens the page for one of them only: the function refuses the other
    if (e instanceof Error && /has no number the school can send a link to/.test(e.message)) return back;
    throw e;
  }
  const text = inviteText(card, month, who.first, family.kids, `${site}/login/parent/open?token=${token}`);
  const res = NextResponse.redirect(`https://wa.me/${digits.length === 10 ? `91${digits}` : digits}?text=${encodeURIComponent(text)}`, 307);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
