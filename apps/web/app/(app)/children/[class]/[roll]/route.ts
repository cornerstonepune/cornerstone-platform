import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { childOf } from "@/lib/children-peek";
import { screensOn } from "@/lib/children-reads";
import { requireRight } from "@/lib/rights";
import { onSite } from "@/lib/site-url";

/** Where the tabs of the page that stood here are on the child's page. */
const NOW: Record<string, string> = { notes: "?tab=notes&show=seen", papers: "?tab=papers", report: "/parent", care: "?tab=care" };

/** A child by class and Sr. No. A child has one page, /growth/[id] (ADR 0291); this address stays so an old link still opens it. A child
 *  the person may not see, or none: the class's own page, which says so. */
export async function GET(req: Request, { params }: { params: Promise<{ class: string; roll: string }> }) {
  const to = (path: string) => NextResponse.redirect(onSite(path, req), 307);
  if (!(await requireRight("children"))) return to("/refused?right=children");
  const me = await requireStaff();
  const { class: classId, roll } = await params;
  const child = (await screensOn()) ? await childOf({ ...me, email: me.email }, classId, roll) : null;
  if (!child) return to(`/children/${encodeURIComponent(classId)}`);
  return to(`/growth/${child.id}${NOW[new URL(req.url).searchParams.get("tab") ?? ""] ?? ""}`);
}
