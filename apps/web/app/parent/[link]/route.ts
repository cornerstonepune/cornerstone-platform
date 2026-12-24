import { NextResponse } from "next/server";
import { openPageLink, pageLinkFor } from "@/lib/page-link";
import { keyOf } from "@/lib/page-link-shape";
import { currentParent, PARENT_LINK_COOKIE, PARENT_LINK_MINUTES, startParentSession } from "@/lib/parent-session";
import { onSite } from "@/lib/site-url";

// A parent's lasting link (ADR 0298): /parent/<family name>-<key>. Fetching it opens nothing, as WhatsApp fetches links for a preview:
// the key moves into this browser's cookie, and /login/parent shows one button. A phone
// this link already signed in goes straight to the family's page, its sign-in renewed. An address of any other shape is not found.
export async function GET(request: Request, { params }: { params: Promise<{ link: string }> }): Promise<NextResponse> {
  const key = keyOf((await params).link);
  if (!key) return new NextResponse(null, { status: 404 });
  const [link, me] = await Promise.all([pageLinkFor(key), currentParent()]);
  const mine = link !== null && me?.id === link.parent;
  // a phone signed in by an old one-time link is signed in by this one from now on, so it stays signed in as long
  const phone = mine && !me.link ? ((await openPageLink(key)) ?? me) : me;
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
      maxAge: PARENT_LINK_MINUTES * 60,
    });
  return answer;
}
