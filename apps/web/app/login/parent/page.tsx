import { BareFrame } from "@/components/app-frame";
import { cookies } from "next/headers";
import { Form } from "@/components/form";
import { Notice } from "@/components/parts";
import { PARENT_LINK_COOKIE, currentParent, linkFor } from "@/lib/parent-session";
import { openParentPage } from "./actions";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

// The parent's way in (ADR 0147 item 2): no form. A parent opens their page from a link the school's WhatsApp sends.
// `?gone=1`: the link they opened is used, unknown or out of time.
// `?view=open` WITH the PARENT_LINK_COOKIE cookie present (app/login/parent/open/route.ts put it there) — ADR 0164 item 7,
// someone else's link (login CSRF):
// - `link = await linkFor(token)` (lib/parent-session.ts; spends nothing). Null → the page shows the `?gone=1`
//   Notice ("This link has run out. …") and the "Send 'hi'" line, and NO button.
// - Else, above the button, one line: "This link is for the number ending <end>. If that is not your number, do not press
//   it: send 'hi' to the school's WhatsApp from your own phone." and, only when `currentParent()` is a parent whose id is
//   NOT `link.parent` (compare ids, never digits: two numbers can end alike), a Notice (tone bamboo): "You are signed in
//   for the number ending <their last four>. Pressing opens the page for the number ending <end> instead." — or, when
//   their last four equal <end>, "You are signed in for another number that also ends <end>. Pressing opens the page for
//   this link's number instead." Then the one button, "Open my family's page" — a <form action={openParentPage}>
//   (./actions.ts) with that one submit button, no fields — in place of the "Send 'hi'" line. Never more than four
//   digits of any number.
// Without the cookie `?view=open` shows the page as it is now.
export default async function ParentSignIn({ searchParams }: Props) {
  const q = await searchParams;
  const token = q.view === "open" ? (await cookies()).get(PARENT_LINK_COOKIE)?.value : undefined;
  const link = token ? await linkFor(token) : null;
  const end = link?.end ?? null;
  const press = link !== null;
  const gone = Boolean(q.gone) || (Boolean(token) && link === null);
  const me = link ? await currentParent() : null;
  const mine = me ? me.phone.slice(-4) : null;
  return (
    <BareFrame>
      <div className="grid gap-[var(--space-1)]">
        <h1 className="text-[length:var(--text-title-page)] leading-tight font-semibold">Your family&apos;s page</h1>
        <p className="text-[var(--ink-muted)]">Fees, timetable, progress and messages for your children, all together.</p>
      </div>
      {gone ? (
        <div className="mt-[var(--space-4)]">
          <Notice tone="bamboo">This link has run out. Send &apos;hi&apos; to the school&apos;s WhatsApp for a new one.</Notice>
        </div>
      ) : null}
      {press ? (
        <div className="card mt-[var(--space-4)] grid gap-[var(--space-3)]">
          <p className="text-[var(--ink-muted)]">
            This link is for the number ending {end}. If that is not your number, do not press it: send &apos;hi&apos; to the school&apos;s WhatsApp from your own phone.
          </p>
          {me && link && me.id !== link.parent ? (
            <Notice tone="bamboo">
              {mine === end
                ? `You are signed in for another number that also ends ${end}. Pressing opens the page for this link's number instead.`
                : `You are signed in for the number ending ${mine}. Pressing opens the page for the number ending ${end} instead.`}
            </Notice>
          ) : null}
          <Form action={openParentPage} submit="Open my family's page" main fields={[]} />
        </div>
      ) : (
        <div className="card mt-[var(--space-4)] grid gap-[var(--space-2)]">
          <h2 className="text-[length:var(--text-title-section)] font-semibold">How to open it</h2>
          <ol className="grid list-decimal gap-[var(--space-2)] pl-[var(--space-4)]">
            <li>
              Send &apos;hi&apos; to the school&apos;s WhatsApp. You get a link that opens this page; it works once, for 10 minutes.
            </li>
            <li>Or ask the school&apos;s office for a new link. A link from the office works once, for 48 hours.</li>
          </ol>
          <p className="text-[length:var(--text-secondary)] text-[var(--ink-muted)]">No password: your WhatsApp number is your key.</p>
        </div>
      )}
    </BareFrame>
  );
}
