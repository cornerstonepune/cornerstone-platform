import { requireRight } from "@/lib/rights";
import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import { reminder } from "../../data";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The row's WhatsApp action: staff only. Asks the engine and goes to the first parent's chat; if nothing can be sent now, back to the family's panel. Nothing is sent from here. */
export async function GET(req: Request, { params }: { params: Promise<{ family: string }> }) {
  // the right of its page (ADR 0198): a handler is a door like any page
  if (!(await requireRight("fees"))) return new Response("Not yours to open.", { status: 403 });
  const me = await requireStaff();
  if (!(await namesMayShow())) return new NextResponse(null, { status: 404 });
  const { family } = await params;
  if (!UUID.test(family)) return new NextResponse(null, { status: 404 });
  const got = await reminder(family, me.email);
  const link = "reminders" in got && got.state === "due" ? got.reminders[0]?.wa_link : undefined;
  // only WhatsApp's own address is followed; anything else goes back to the family's panel
  return NextResponse.redirect(link?.startsWith("https://wa.me/") ? link : new URL(`/fees?drawer=${family}`, req.url), 307);
}
