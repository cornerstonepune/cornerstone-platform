import type { Metadata } from "next";
import { BrandMark } from "@/components/brand-mark";
import { ParentHead } from "@/components/parent-frame";
import { sql } from "@/lib/db";
import { tokenHash } from "@/lib/password-links";
import { schoolToday } from "@/lib/school-clock";
import { parentFeeTerms, parentMoney, type Asks } from "@/app/parent/data";
import { PayCards } from "@/app/parent/pay/pay-cards";

// The pay link (ADR 0227): the school's WhatsApp reminder carries /pay/<token>; opening it shows the family's pay page with no sign-in.
// Only what paying needs: the year, how to pay, what is due, after you pay. Never the statement, a receipt or the parent console, and
// no link into it. An unknown, ended or switched-off link is the ended page, never a redirect. The address holds the key, so search
// engines are told nothing and other sites are sent no referrer.
export const metadata: Metadata = {
  title: "Pay school fees",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const FRAME = "mx-auto max-w-240 px-[var(--space-3)] py-[var(--space-4)] text-[length:var(--text-body)] text-[var(--ink)]";

export default async function PayLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const key = tokenHash(token);
  const [link] = await sql<{ parent: string | null; asks: Asks | null }[]>`select pii.pay_link_parent(${key}) as parent, pii.pay_link_asks(${key}) as asks`;
  const parent = link?.parent ?? null;
  // an invoice asks for what falls due by its day (ADR 0335); a reminder, for what is due the day it is opened
  const asks = link?.asks?.upto ? link.asks : undefined;
  const [money, today, terms] = parent ? await Promise.all([parentMoney(parent, asks), schoolToday(), parentFeeTerms(parent)]) : [null, "", []];
  return (
    <main data-frame="pay-link" className={`min-h-dvh bg-[var(--ground)] ${FRAME}`}>
      <div className="mb-[var(--space-4)]">
        <BrandMark />
      </div>
      {parent ? (
        <>
          <ParentHead title="Pay school fees" line="What is due and how to pay it." />
          <PayCards pay={money?.pay ?? null} account={money?.account ?? null} today={today} token={token} terms={terms} fees={money?.fees ?? []} invoice={Boolean(asks)} />
        </>
      ) : (
        <ParentHead title="This link has ended" line="Ask the school office for a new one." />
      )}
    </main>
  );
}
