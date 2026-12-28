import { BareFrame } from "@/components/app-frame";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Form } from "@/components/form";
import { Notice } from "@/components/parts";
import { pagesOff } from "@/lib/parent-pages";
import { PARENT_LINK_COOKIE, currentParent, linkFor, oldLinkParent } from "@/lib/parent-session";
import { ASK_COOKIE, codeChat, pageLinkFor } from "@/lib/page-link";
import { ActionAnchor } from "@/components/ui/action";
import { askForNewLink, askThisPhone, openParentPage } from "./actions";
import { WaitForYes } from "./wait-for-yes";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

// The parent's way in (ADR 0147 item 2): no form. A parent opens their page from a link the school's WhatsApp sends.
// `?gone=1`: the link they opened is used, unknown or out of time.
// `?view=open` WITH the PARENT_LINK_COOKIE cookie present (app/login/parent/open/route.ts put it there) — ADR 0164 item 7,
// someone else's link (login CSRF):
// - `link = await linkFor(token)` (lib/parent-session.ts; spends nothing). Null → the page shows the `?gone=1`
//   Notice ("This link has run out. …") and how to ask for a new one, and NO button.
// - Else, above the button, one line: "This link is for the number ending <end>. If that is not your number, do not press
//   it: message the school on WhatsApp from your own phone." and, only when `currentParent()` is a parent whose id is
//   NOT `link.parent` (compare ids, never digits: two numbers can end alike), a Notice (tone bamboo): "You are signed in
//   for the number ending <their last four>. Pressing opens the page for the number ending <end> instead." — or, when
//   their last four equal <end>, "You are signed in for another number that also ends <end>. Pressing opens the page for
//   this link's number instead." Then the one button, "Open my family's page" — a <form action={openParentPage}>
//   (./actions.ts) with that one submit button, no fields — in place of how to ask for a link. Never more than four
//   digits of any number.
// A phone already signed in never meets this page for its own link or an old one: it goes to `/parent` (24 Dec 2026: parents tap the
// same WhatsApp message again). Only a good link for ANOTHER parent stops it, with the notice above.
// An old link whose parent the school knows gets one button, "Ask for a new link" (./actions.ts `askForNewLink`); `?asked=1` says it went.
// A lasting link (ADR 0298, app/parent/[link]/route.ts) shows the same button on its first phone. Once a phone has opened it, another one (ADR 0299)
// is asked to send a ready-written WhatsApp message with a code from the number on record; the page then opens by itself.
// Without the cookie `?view=open` shows the page as it is now.
export default async function ParentSignIn({ searchParams }: Props) {
  const q = await searchParams;
  const token = q.view === "open" || q.gone ? (await cookies()).get(PARENT_LINK_COOKIE)?.value : undefined;
  const lasting = token ? await pageLinkFor(token) : null;
  const link = lasting ?? (token ? await linkFor(token) : null);
  const end = link?.end ?? null;
  // a lasting link another phone has opened: this one is checked first (ADR 0299)
  const check = lasting?.checked ?? false;
  const ask = check ? (await cookies()).get(ASK_COOKIE)?.value : undefined;
  const chat = ask ? await codeChat(ask) : null;
  const press = link !== null;
  const gone = Boolean(q.gone) || (Boolean(token) && link === null);
  const me = await currentParent();
  if (me && (!link || link.parent === me.id)) redirect("/parent");
  const canAsk = token && !link ? (await oldLinkParent(token)) !== null : false;
  const mine = me ? me.phone.slice(-4) : null;
  // it promises only the parts the school has switched on
  const off = await pagesOff();
  const has = new Intl.ListFormat("en-GB").format(["Fees", "daycare", ...(["timetable", "progress", "messages"] as const).filter((p) => !off.has(p))]);
  return (
    <BareFrame>
      <div className="grid gap-[var(--space-1)]">
        <h1 className="text-[length:var(--text-title-page)] leading-tight font-semibold">Your family&apos;s page</h1>
        <p className="text-[var(--ink-muted)]">{has} for your children, all together.</p>
      </div>
      {gone ? (
        <div className="mt-[var(--space-4)]">
          <Notice tone="bamboo">This link has run out. Message the school on WhatsApp for a new one.</Notice>
        </div>
      ) : null}
      {q.asked ? (
        <div className="mt-[var(--space-4)]">
          <Notice tone="neem">The office has your message. A new link will come on WhatsApp, to the number the school has for you.</Notice>
        </div>
      ) : canAsk ? (
        <div className="card mt-[var(--space-4)] grid gap-[var(--space-3)]">
          <p>Or ask the school&apos;s office for a new link here. It will come on WhatsApp, to the number the school has for you.</p>
          <Form action={askForNewLink} submit="Ask for a new link" main fields={[]} />
        </div>
      ) : press ? (
        <div className="card mt-[var(--space-4)] grid gap-[var(--space-3)]">
          {check ? null : (
            <p className="text-[var(--ink-muted)]">
              This link is for the number ending {end}. If that is not your number, do not press it: message the school on WhatsApp from your own phone.
            </p>
          )}
          {me && link && me.id !== link.parent ? (
            <Notice tone="bamboo">
              {mine === end
                ? `You are signed in for another number that also ends ${end}. Pressing opens the page for this link's number instead.`
                : `You are signed in for the number ending ${mine}. Pressing opens the page for the number ending ${end} instead.`}
            </Notice>
          ) : null}
          {!check ? (
            <Form action={openParentPage} submit="Open my family's page" main fields={[]} />
          ) : chat ? (
            <>
              <p>
                Tap the button and press send in WhatsApp. It must come from the number ending {end}. Then come back to this page.
              </p>
              <ActionAnchor kind="send" icon="whatsapp" primary href={chat} target="_blank" rel="noopener">
                Send the message
              </ActionAnchor>
              <p>
                Code <strong className="num">{ask?.split(".")[1]}</strong>
              </p>
              <WaitForYes open={openParentPage} />
              <p className="text-[var(--ink-muted)]">Can&apos;t send it from that number? Ask the school&apos;s office for a new link.</p>
            </>
          ) : (
            <>
              <p>This link is for the number ending {end}, and it is already open on another phone. To keep your children&apos;s page private, we check each new phone once, on WhatsApp.</p>
              <Form action={askThisPhone} submit="Open it on this phone too" main fields={[]} />
            </>
          )}
        </div>
      ) : (
        <div className="card mt-[var(--space-4)] grid gap-[var(--space-2)]">
          <h2 className="text-[length:var(--text-title-section)] font-semibold">How to open it</h2>
          <ol className="grid list-decimal gap-[var(--space-2)] pl-[var(--space-4)]">
            <li>Tap the link the school sent you on WhatsApp. It is yours, and it does not run out.</li>
            <li>Can&apos;t find it? Message the school on WhatsApp and ask the school&apos;s office for a new link.</li>
          </ol>
          <p className="text-[length:var(--text-secondary)] text-[var(--ink-muted)]">No password: your WhatsApp number is your key.</p>
        </div>
      )}
    </BareFrame>
  );
}
