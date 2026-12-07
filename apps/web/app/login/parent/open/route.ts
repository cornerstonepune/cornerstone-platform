import { NextResponse } from "next/server";
import { openWaLink, startParentSession } from "@/lib/parent-session";

// Where the WhatsApp sign-in link lands (ADR 0147 item 2): `/login/parent/open?token=…`. A good link is spent
// (`openWaLink`), the parent's session starts (`startParentSession`) and the answer is a redirect to `/parent`; any other
// link → a redirect to `/login/parent?gone=1`. The token is never logged.
export async function GET(request: Request): Promise<NextResponse> {
  const parent = await openWaLink(new URL(request.url).searchParams.get("token") ?? "");
  if (!parent) return NextResponse.redirect(new URL("/login/parent?gone=1", request.url));
  await startParentSession(parent);
  return NextResponse.redirect(new URL("/parent", request.url));
}
