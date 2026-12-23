import { NextResponse } from "next/server";
import { waDigits } from "@/app/(app)/attendance/data";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { school } from "@/lib/queries-coordinator";
import { requireRight } from "@/lib/rights";
import { onSite } from "@/lib/site-url";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "WhatsApp <parent>" on a family's page: staff holding `families` only. Opens that parent's chat, empty; nothing is sent from here,
 *  and the page itself keeps the number masked. A phone that is not a mobile: back to Families. */
export async function GET(req: Request, { params }: { params: Promise<{ parent: string }> }) {
  if (!(await requireRight("families"))) return new Response("Not yours to open.", { status: 403 });
  await requireStaff();
  const { parent } = await params;
  if (!UUID.test(parent)) return new NextResponse(null, { status: 404 });
  const [who] = await sql<{ phone: string | null }[]>`
    select pp.phone from parent p join pii.parent pp on pp.parent_id = p.id
    where p.id = ${parent}::uuid and p.tenant_id = ${school()}`;
  const digits = waDigits(who?.phone ?? "");
  return NextResponse.redirect(digits ? `https://wa.me/${digits}` : onSite("/setup/families", req), 307);
}
