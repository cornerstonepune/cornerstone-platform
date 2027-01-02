import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { namesMayShow, school } from "@/lib/queries-coordinator";
import { requireRight } from "@/lib/rights";
import { mobile, one, receiptAt, whatsapp } from "../data";
import { onSite } from "@/lib/site-url";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A receipt's WhatsApp button (ADR 0252): `?r=<receipt>&parent=<parent id>`. Notes that the office opened the chat, then goes
 *  to WhatsApp with the receipt's words filled in. Nothing is sent from here: the office presses send in WhatsApp. */
export async function GET(req: Request) {
  if (!(await requireRight("receipts"))) return new Response("Not yours to open.", { status: 403 });
  const me = await requireStaff();
  if (!(await namesMayShow())) return new NextResponse(null, { status: 404 });
  const q = new URL(req.url).searchParams;
  const no = (q.get("r") ?? "").slice(0, 40);
  const parent = q.get("parent") ?? "";
  const r = no && UUID.test(parent) ? await one(no, me.email) : null;
  const p = r?.parents.find((x) => x.id === parent);
  if (!r || !p || !mobile(p.phone)) return NextResponse.redirect(onSite(r ? receiptAt(r.link.family, no) : "/fees", req), 307);
  await sql`insert into fee_receipt_send (tenant_id, payment_id, parent_id, channel, state, asked_by)
            values (${school()}, ${r.paymentId}, ${p.id}, 'whatsapp', 'opened', ${me.email})`;
  return NextResponse.redirect(whatsapp(p.phone as string, p.first, r, r.school, r.waWords), 307);
}
