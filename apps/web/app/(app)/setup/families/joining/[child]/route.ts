import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { named, type Questions } from "@/lib/joining-form";
import { school } from "@/lib/queries-coordinator";
import { requireRight } from "@/lib/rights";
import { siteUrl } from "@/lib/site-url";
import { onSite } from "@/lib/site-url";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The Families row's "Send on WhatsApp" for a child's joining form (ADR 0234): staff holding `families` only. Records that
 *  the school asked on WhatsApp (`public.joining_form_ask`), then opens the first parent's chat with the school's message
 *  written in (config `joining_form.parts` → `whatsapp`). Nothing is sent from here: the office presses send in WhatsApp.
 *  No parent with a phone, or no site name: back to Families. */
export async function GET(req: Request, { params }: { params: Promise<{ child: string }> }) {
  if (!(await requireRight("families"))) return new Response("Not yours to open.", { status: 403 });
  const me = await requireStaff();
  const { child } = await params;
  if (!UUID.test(child)) return new NextResponse(null, { status: 404 });
  const back = NextResponse.redirect(onSite("/setup/families", req), 307);
  const site = siteUrl();
  const [who] = await sql<{ parent: string | null; phone: string | null; kid: string | null; words: Questions | null }[]>`
    select pp.first_name as parent, pp.phone, n.first_name as kid,
           (select value from config where key = 'joining_form.parts' and tenant_id = ${school()}) as words
    from family_child fc
    cross join lateral pii.read_child(fc.child_id, ${me.email}) n
    left join lateral (select pp.first_name, pp.phone from parent p join pii.parent pp on pp.parent_id = p.id
                       where p.family_id = fc.family_id and pp.phone is not null order by p.created_at, p.id limit 1) pp on true
    where fc.child_id = ${child}::uuid and fc.tenant_id = ${school()}`;
  const digits = (who?.phone ?? "").replace(/\D/g, "");
  if (!who || !site || !who.words?.whatsapp || digits.length < 10) return back;
  await sql`select public.joining_form_ask(${child}::uuid, 'whatsapp')`;
  const text = named(who.words.whatsapp, who.kid ?? "your child").replaceAll("{parent}", who.parent ?? "").replaceAll("{link}", `${site}/parent`);
  return NextResponse.redirect(`https://wa.me/${digits.length === 10 ? `91${digits}` : digits}?text=${encodeURIComponent(text)}`, 307);
}
