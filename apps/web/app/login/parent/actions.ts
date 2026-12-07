"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { openWaLink, PARENT_LINK_COOKIE, startParentSession } from "@/lib/parent-session";

// "Open my family's page" (ADR 0147 item 14): the press that spends the WhatsApp sign-in link. Every function a
// "use server" module exports is a door of its own: this one trusts nothing but the link cookie.

/** Reads cookie PARENT_LINK_COOKIE (lib/parent-session.ts) and deletes it whatever happens; spends the link with
 *  `openWaLink(token)` (one statement, unchanged). A parent → `startParentSession(parent)` then `redirect("/parent")`.
 *  No cookie, or a link that is unknown, used, run out or whose number is now nobody's or someone else's →
 *  `redirect("/login/parent?gone=1")`. The token is never logged. */
export async function openParentPage(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(PARENT_LINK_COOKIE)?.value ?? "";
  jar.delete({ name: PARENT_LINK_COOKIE, path: "/login/parent" });
  const parent = await openWaLink(token);
  if (!parent) redirect("/login/parent?gone=1");
  await startParentSession(parent);
  redirect("/parent");
}
