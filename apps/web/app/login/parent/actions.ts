"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { ASK_COOKIE, ASK_MINUTES, askToOpen, openPageLink, pageLinkFor } from "@/lib/page-link";
import { oldLinkParent, openWaLink, PARENT_LINK_COOKIE, startParentSession } from "@/lib/parent-session";

// "Open my family's page" (ADR 0147 item 14): the press that spends the WhatsApp sign-in link. Every function a
// "use server" module exports is a door of its own: this one trusts nothing but the link cookie.

/** Reads cookie PARENT_LINK_COOKIE (lib/parent-session.ts) ; spends the link with `openWaLink(token)` (one
 *  statement, unchanged), or a lasting one with `openPageLink` (ADR 0298: the first phone, or one the parent's WhatsApp confirmed; any
 *  other goes back to the page, which offers the check). A parent → the cookie is deleted, `startParentSession(parent)`, then `redirect("/parent")`.
 *  No cookie, or a link that is unknown, used, run out or whose number is now nobody's or someone else's →
 *  `redirect("/login/parent?gone=1")`, the cookie kept for its ten minutes so the page can offer `askForNewLink`. The token is
 *  never logged. */
export async function openParentPage(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(PARENT_LINK_COOKIE)?.value ?? "";
  const parent = (await openWaLink(token)) ?? (await openPageLink(token, jar.get(ASK_COOKIE)?.value));
  if (!parent) redirect((await pageLinkFor(token)) ? "/login/parent?view=open" : "/login/parent?gone=1");
  jar.delete({ name: PARENT_LINK_COOKIE, path: "/login/parent" });
  jar.delete({ name: ASK_COOKIE, path: "/login/parent" });
  await startParentSession(parent);
  redirect("/parent");
}

/** "Open it on this phone too" (ADR 0298): writes down this browser's ask and keeps its secret and code in a cookie; the page then shows the
 *  WhatsApp message to send. It opens nothing. */
export async function askThisPhone(): Promise<void> {
  const jar = await cookies();
  const ask = await askToOpen(jar.get(PARENT_LINK_COOKIE)?.value ?? "");
  if (!ask) redirect("/login/parent?view=open");
  jar.set(ASK_COOKIE, ask, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/login/parent", maxAge: ASK_MINUTES * 60 });
  redirect("/login/parent?view=open");
}

/** What the office reads on the ticket. */
const ASK = "My link to the family's page does not open any more. Please send me a new one.";

/** "Ask for a new link", on an old link's page: a ticket for the office (type `daycare`: Kartik's and Lakshmi's desk, the people who
 *  send the links) from the parent the old link was made for. It signs in nobody and shows nothing of the family; the office sends
 *  the new link to the number on record, never to whoever pressed. Once a day a parent: a second press files nothing. */
export async function askForNewLink(): Promise<void> {
  const parent = await oldLinkParent((await cookies()).get(PARENT_LINK_COOKIE)?.value ?? "");
  if (!parent) redirect("/login/parent?gone=1");
  await sql`
    select pii.file_parent_request_typed(${parent}, null, 'daycare', ${ASK}, null, null, '[]'::jsonb)
    where not exists (select 1 from pii.parent_requests(${parent}) r where r.body = ${ASK} and r.created_at > now() - interval '1 day')`;
  redirect("/login/parent?asked=1");
}
