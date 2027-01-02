import { requireRight } from "@/lib/rights";
import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import { siteUrl } from "@/lib/site-url";
import { reminder } from "../../data";
import { onSite } from "@/lib/site-url";
import { COVERS } from "@/lib/fee-services";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The row's WhatsApp action: staff only. Asks the engine and goes to a parent's chat (`?parent=<n>`, the first by default); if nothing can be sent now, back to the family's page. Nothing is sent from here. */
export async function GET(req: Request, { params }: { params: Promise<{ family: string }> }) {
  // the right of its page (ADR 0198): a handler is a door like any page
  if (!(await requireRight("fees"))) return new Response("Not yours to open.", { status: 403 });
  const me = await requireStaff();
  if (!(await namesMayShow())) return new NextResponse(null, { status: 404 });
  const { family } = await params;
  if (!UUID.test(family)) return new NextResponse(null, { status: 404 });
  // `?parent=<n>`: that parent's button (digits; the first by default). While the school's pay-link switch is on the engine puts a new pay link in that parent's message.
  const q = new URL(req.url).searchParams;
  const asked = q.get("parent") ?? "";
  const n = /^\d{1,3}$/.test(asked) ? Number(asked) : 0;
  // `?upto=<day>`: an invoice for what falls due by that day, of one of the three alone when `covers` says so (ADR 0335)
  const upto = q.get("upto") ?? "";
  const covers = COVERS.find((c) => c === q.get("covers"));
  // the link's site is NEXT_PUBLIC_SITE_URL, never the request's Host (ADR 0175 item 8): unset, the engine makes no link
  const got = await reminder(family, me.email, { pay_link_for: n, site: siteUrl() ?? undefined, ...(DAY.test(upto) ? { upto, covers } : {}) });
  const reminders = "reminders" in got && got.state === "due" ? got.reminders : [];
  const link = (reminders[n] ?? reminders[0])?.wa_link;
  // only WhatsApp's own address is followed; anything else goes back to the family's page
  return NextResponse.redirect(link?.startsWith("https://wa.me/") ? link : onSite(`/setup/families/${family}`, req), 307);
}
