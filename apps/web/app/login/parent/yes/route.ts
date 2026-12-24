import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { ASK_COOKIE, confirmed } from "@/lib/page-link";
import { PARENT_LINK_COOKIE } from "@/lib/parent-session";

/** What a waiting phone asks every few seconds (ADR 0298): has the parent's WhatsApp confirmed THIS browser's own ask? Yes or no only;
 *  it opens nothing (./actions.ts `openParentPage` does). */
export async function GET(): Promise<NextResponse> {
  const jar = await cookies();
  const yes = await confirmed(jar.get(PARENT_LINK_COOKIE)?.value ?? "", jar.get(ASK_COOKIE)?.value ?? "");
  return NextResponse.json({ yes }, { headers: { "Cache-Control": "no-store" } });
}
