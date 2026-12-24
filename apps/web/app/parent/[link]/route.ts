import { NextResponse } from "next/server";
import { openPageLink, pageLinkFor } from "@/lib/page-link";
import { keyOf } from "@/lib/page-link-shape";
import { currentParent, PARENT_LINK_COOKIE, PARENT_LINK_MINUTES, startParentSession } from "@/lib/parent-session";
import { onSite } from "@/lib/site-url";

// A parent's lasting link (ADR 0298): /parent/<family name>-<key>. Fetching it opens nothing, as WhatsApp fetches links for a preview:
// the key moves into this browser's cookie, and /login/parent decides (the first phone presses once, another phone is checked). A phone
// this link already signed in goes straight to the family's page, its sign-in renewed. An address of any other shape is not found.
export async function GET(request: Request, { params }: { params: Promise<{ link: string }> }): Promise<NextResponse> {
  const key = keyOf((await params).link);
  if (!key) return new NextResponse(null, { status: 404 });
  const [link, me] = await Promise.all([pageLinkFor(key), currentParent()]);
  const mine = link !== null && me?.id === link.parent;
  // a phone signed in by an old one-time link is this link's first phone, if none was: the free first opening is not left lying about
  const phone = mine && !me.link && !link.opened ? ((await openPageLink(key, undefined)) ?? me) : me;
  if (mine && phone?.link) await startParentSession(phone);
  const answer = NextResponse.redirect(onSite(mine ? "/parent" : "/login/parent?view=open", request));
  answer.headers.set("Cache-Control", "no-store");
  answer.headers.set("Referrer-Policy", "no-referrer");
  if (!mine)
    answer.cookies.set(PARENT_LINK_COOKIE, key, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/login/parent",
      maxAge: 2 * PARENT_LINK_MINUTES * 60, // longer than an ask lives (lib/page-link.ts ASK_MINUTES)
    });
  return answer;
}
