import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { VIEW_COOKIE } from "@/lib/session-cookie";
import { onSite } from "@/lib/site-url";

// "Stop seeing as parent" (ADR 0172 item 6): deletes `cs_parent_view` and goes back to Families. A plain form post, so the
// browser finishes it (cookie gone) before it can go anywhere else.
export async function POST(request: Request) {
  await requireStaff();
  (await cookies()).delete(VIEW_COOKIE);
  return NextResponse.redirect(onSite("/setup/families", request), 303);
}
