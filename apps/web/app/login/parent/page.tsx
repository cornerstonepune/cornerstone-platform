import { BareFrame } from "@/components/app-frame";
import { cookies } from "next/headers";
import { Form } from "@/components/form";
import { Notice } from "@/components/parts";
import { PARENT_LINK_COOKIE } from "@/lib/parent-session";
import { openParentPage } from "./actions";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

// The parent's way in (ADR 0147 item 2): no form. A parent opens their page from a link the school's WhatsApp sends.
// `?gone=1`: the link they opened is used, unknown or out of time.
// `?view=open` WITH the PARENT_LINK_COOKIE cookie present (app/login/parent/open/route.ts put it there): one button,
// "Open my family's page" — a <form action={openParentPage}> (./actions.ts) with that one submit button, no fields —
// in place of the "Send 'hi'" line. Without the cookie `?view=open` shows the page as it is now. (ADR 0147 item 14.)
export default async function ParentSignIn({ searchParams }: Props) {
  const q = await searchParams;
  const press = q.view === "open" && Boolean((await cookies()).get(PARENT_LINK_COOKIE)?.value);
  return (
    <BareFrame>
      <h1 className="text-[length:var(--text-title-page)] leading-tight">Your family&apos;s page</h1>
      {q.gone ? (
        <div className="mt-4">
          <Notice tone="bamboo">This link has run out. Send &apos;hi&apos; to the school&apos;s WhatsApp for a new one.</Notice>
        </div>
      ) : null}
      {press ? (
        <div className="mt-4">
          <Form action={openParentPage} submit="Open my family's page" main fields={[]} />
        </div>
      ) : (
        <p className="mt-2 mb-4 text-[length:var(--text-label)] text-[var(--ink-muted)]">
          Send &apos;hi&apos; to the school&apos;s WhatsApp. You get a link that opens this page; it works once, for 10 minutes.
        </p>
      )}
    </BareFrame>
  );
}
