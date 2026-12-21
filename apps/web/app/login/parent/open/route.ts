import { NextResponse } from "next/server";
import { PARENT_LINK_COOKIE, PARENT_LINK_MINUTES } from "@/lib/parent-session";
import { onSite } from "@/lib/site-url";

// Where the WhatsApp sign-in link lands (ADR 0147 items 2, 14): `/login/parent/open?token=…`. Opening it SPENDS
// NOTHING and reads nothing in the database — WhatsApp and link scanners fetch it for a preview. Copy
// app/login/link/route.ts:
// - no token (missing or empty) → redirect to `/login/parent?gone=1`, no cookie set;
// - else → redirect to the clean `/login/parent?view=open` (the token in no address, history or log), the answer
//   setting cookie PARENT_LINK_COOKIE (lib/parent-session.ts) = the token: httpOnly, secure in production, sameSite
//   "lax", path "/login/parent", maxAge PARENT_LINK_MINUTES * 60.
// The parent is signed in only by pressing the page's button (app/login/parent/actions.ts `openParentPage`).
export async function GET(request: Request): Promise<NextResponse> {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  if (!token) return NextResponse.redirect(onSite("/login/parent?gone=1", request));
  const answer = NextResponse.redirect(onSite("/login/parent?view=open", request));
  answer.cookies.set(PARENT_LINK_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/login/parent",
    maxAge: PARENT_LINK_MINUTES * 60,
  });
  return answer;
}
