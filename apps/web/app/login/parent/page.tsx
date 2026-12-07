import { BareFrame } from "@/components/app-frame";
import { Notice } from "@/components/parts";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

// The parent's way in (ADR 0147 item 2): no form. A parent opens their page from a link the school's WhatsApp sends.
// `?gone=1`: the link they opened is used, unknown or out of time.
export default async function ParentSignIn({ searchParams }: Props) {
  const q = await searchParams;
  return (
    <BareFrame>
      <h1 className="text-[length:var(--text-title-page)] leading-tight">Your family&apos;s page</h1>
      {q.gone ? (
        <div className="mt-4">
          <Notice tone="bamboo">This link has run out. Send &apos;hi&apos; to the school&apos;s WhatsApp for a new one.</Notice>
        </div>
      ) : null}
      <p className="mt-2 mb-4 text-[length:var(--text-label)] text-[var(--ink-muted)]">
        Send &apos;hi&apos; to the school&apos;s WhatsApp. You get a link that opens this page; it works once, for 10 minutes.
      </p>
    </BareFrame>
  );
}
