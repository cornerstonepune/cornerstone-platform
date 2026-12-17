import { ParentFrame, ParentHead } from "@/components/parent-frame";
import { Notice } from "@/components/parts";
import { rupees } from "@/lib/money-format";
import { parentPage } from "@/lib/parent-session";
import { parentAccount, parentFeeTerms, parentPay, parentYears } from "../data";
import { PayCards, upcomingLines } from "./pay-cards";
import { StatementTable, parentStatement, statementSoFar } from "../receipts/payments";
import { schoolToday } from "@/lib/school-clock";

// The Fees tab, /parent/pay (SO-care frame 6, ticket #1136, ADR 0159 item 6, ADR 0169; one kit, ADR 0213 B4): the family's year in one
// box (fees for the year, paid, still to pay, the next payment), then what is due now with where to pay and "After you pay" (the claim
// with its screenshot; a claim moves no balance), then the family's whole statement: every charge and payment with the running balance (ADR 0215).
const whole = (n: number | string) => rupees(n).replace(/\.00$/, "");

export default async function ParentPayPage() {
  const me = await parentPage();
  const [pay, account, everything, terms, years] = await Promise.all([parentPay(me.id), parentAccount(me.id), parentStatement(me.id), parentFeeTerms(me.id), parentYears(me.id)]);
  const statement = statementSoFar(everything);
  const lines = pay?.lines ?? [];
  const newest = pay?.claims[0];
  const today = await schoolToday();

  return (
    <ParentFrame me={me} trail={[["Fees"]]}>
      <ParentHead title="Fees" line="What is due, how to pay, and every charge and payment on your account." />
      {newest?.status === "rejected" ? (
        <Notice tone="terracotta">
          The office could not accept your payment of {whole(newest.amount)}. “{newest.reason}” {lines.length > 0 ? "Send it again with the right reference, or message" : "Message"} the school on WhatsApp.
        </Notice>
      ) : null}

      <PayCards pay={pay} account={account} today={today} terms={terms} upcoming={upcomingLines(everything, today)} years={years} />

      <section aria-label="Statement" className="mt-[var(--space-5)] grid gap-[var(--space-2)]">
        <h2 className="text-[length:var(--text-title-section)] font-semibold">Statement</h2>
        <p className="text-[var(--ink-muted)]">
          {statement.length
            ? "Every fee that has fallen due and every payment the school has recorded, oldest first, with the balance after each (“ahead” means paid before it was due). Open a receipt to print or save it."
            : "Nothing has fallen due or been paid yet."}
        </p>
        {statement.length ? <StatementTable rows={statement} /> : null}
      </section>
    </ParentFrame>
  );
}
