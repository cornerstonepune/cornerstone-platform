import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import { reminder } from "../../data";

/** The row's WhatsApp action: staff only. Asks the engine and goes to the first parent's chat; if nothing can be sent now, back to the family's panel. Nothing is sent from here. */
export async function GET(req: Request, { params }: { params: Promise<{ family: string }> }) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return new NextResponse(null, { status: 404 });
  const { family } = await params;
  const got = /^[0-9a-f-]{36}$/i.test(family) ? await reminder(family, me.email) : null;
  const link = got && "reminders" in got && got.state === "due" ? got.reminders[0]?.wa_link : undefined;
  return NextResponse.redirect(link ?? new URL(`/fees?drawer=${family}`, req.url), 307);
}
