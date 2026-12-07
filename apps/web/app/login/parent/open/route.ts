import type { NextResponse } from "next/server";

// Where the WhatsApp sign-in link lands (ADR 0147 item 2): `/login/parent/open?token=…`. A good link is spent
// (`openWaLink`), the parent's session starts (`startParentSession`) and the answer is a redirect to `/parent`; any other
// link → a redirect to `/login/parent?gone=1`. The token is never logged.
export async function GET(request: Request): Promise<NextResponse> {
  void request;
  throw new Error("not implemented");
}
