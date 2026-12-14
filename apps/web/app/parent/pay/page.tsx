import { ParentCard, ParentFrame, ParentHead } from "@/components/parent-frame";
import { Notice } from "@/components/parts";
import { PaidSplit } from "@/components/share-bar";
import { StatusChip } from "@/components/status-chip";
import { rupees } from "@/lib/money-format";
import { parentPage } from "@/lib/parent-session";
import { parentAccount, parentFeeTerms, parentPay } from "../data";
import { StatementTable, parentStatement, statementSoFar } from "../receipts/payments";
import { ClaimForm } from "./claim-form";
import { schoolToday } from "@/lib/school-clock";

// The Fees tab, /parent/pay (SO-care frame 6, ticket #1136, ADR 0159 item 6, ADR 0169; one kit, ADR 0213 B4): the family's year in one
// box (fees for the year, paid, still to pay, the next payment), then what is due now with where to pay and "After you pay" (the claim
// with its screenshot; a claim moves no balance), then the family's whole statement: every charge and payment with the running balance (ADR 0215).
const SERVICE = { school: "School", daycare: "Daycare", after_school: "Club", transport: "Transport" } as const;
const whole = (n: number | string) => rupees(n).replace(/\.00$/, "");

export default async function ParentPayPage() {
  const me = await parentPage();
  const [pay, account, everything, terms] = await Promise.all([parentPay(me.id), parentAccount(me.id), parentStatement(me.id), parentFeeTerms(me.id)]);
  const statement = statementSoFar(everything);
  const lines = pay?.lines ?? [];
  const to = pay?.pay_to ?? null;
  const bank = to?.account_name && to.account_number && to.ifsc ? to : null; // config may hold only UPI, or only the bank
  const due = Math.round(lines.reduce((sum, l) => sum + Math.round(l.amount * 100), 0)) / 100;
  const newest = pay?.claims[0];
  const owed = Number(account?.owed ?? 0);
  const balance = Number(account?.balance ?? 0);
  // paid is green; what remains is red while a line is not paid, amber when every line waits on the office's check, grey when nothing is due
  const rest = lines.some((l) => l.state === "not_paid") ? "act" : lines.length ? "wait" : "quiet";
  const today = await schoolToday();
  const on = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

  return (
    <ParentFrame me={me} trail={[["Fees"]]}>
      <ParentHead title="Fees" line="What is due, how to pay, and every charge and payment on your account." />
      {newest?.status === "rejected" ? (
        <Notice tone="terracotta">
          The office could not accept your payment of {whole(newest.amount)}. “{newest.reason}” {lines.length > 0 ? "Send it again with the right reference, or message" : "Message"} the school on WhatsApp.
        </Notice>
      ) : null}

      {/* two stacks, so a short card never leaves a hole beside a tall one (ADR 0213 rule 5) */}
      <div className="grid items-start gap-[var(--space-3)] md:grid-cols-2">
        <div className="grid gap-[var(--space-3)]">
          {account ? (
            <ParentCard title="This school year">
              <PaidSplit paid={rupees(account.paid)} remainingWords="Still to pay" remaining={rupees(Math.max(balance, 0))} credit={balance < 0 ? rupees(-balance) : undefined} share={owed > 0 ? (Number(account.paid) / owed) * 100 : 100} rest={rest} />
              <dl className="grid grid-cols-[auto_1fr] gap-x-[var(--space-4)] gap-y-[var(--space-1)] border-t border-[var(--line)] pt-[var(--space-2)]">
                <dt className="text-[var(--ink-muted)]">Fees for the year</dt>
                <dd className="num text-right">{rupees(account.owed)}</dd>
                <dt className="text-[var(--ink-muted)]">Paid</dt>
                <dd className="num text-right">{rupees(account.paid)}</dd>
                {account.next_due && balance > 0 ? (
                  <>
                    <dt className="text-[var(--ink-muted)]">Next payment</dt>
                    <dd className="num text-right">
                      {whole(account.next_amount ?? 0)} on {on(account.next_due)}
                    </dd>
                  </>
                ) : null}
              </dl>
            </ParentCard>
          ) : null}
          {terms.map((t) => (
            <ParentCard key={`${t.child_first_name}${t.year_label}`} title={`${t.child_first_name ?? "Your child"}'s fee, ${t.year_label}`}>
              <dl className="grid grid-cols-[auto_1fr] gap-x-[var(--space-4)] gap-y-[var(--space-1)]">
                <dt className="text-[var(--ink-muted)]">School&apos;s fee</dt>
                <dd className="num text-right">{whole(t.school_fee)}</dd>
                {t.school_fee > t.agreed_fee ? (
                  <>
                    <dt className="text-[var(--ink-muted)]">Concession</dt>
                    <dd className="num text-right text-[var(--state-ok)]">−{whole(t.school_fee - t.agreed_fee)}</dd>
                  </>
                ) : null}
                <dt className="font-semibold">Your fee for the year</dt>
                <dd className="num text-right font-semibold">{whole(t.agreed_fee)}</dd>
              </dl>
              <ul aria-label={`${t.child_first_name ?? "Your child"}'s instalments`} className="grid border-t border-[var(--line)] pt-[var(--space-2)]">
                {t.lines.map((l, i) => (
                  <li key={i} className="grid grid-cols-[auto_1fr_auto] items-baseline gap-x-[var(--space-3)] py-[var(--space-1)]">
                    <span className="num text-[var(--ink-muted)]">{on(l.due_on)}</span>
                    <span>{l.label}</span>
                    <span className="num text-right font-semibold">{whole(l.amount)}</span>
                  </li>
                ))}
              </ul>
            </ParentCard>
          ))}
          {lines.length ? (
          <ParentCard title="How to pay">
            <p className="text-[var(--ink-muted)]">Pay in your own UPI or bank app. Nothing is paid on this page.</p>
            {to?.upi || bank ? (
              <dl className="grid grid-cols-[auto_1fr] gap-x-[var(--space-4)] gap-y-[var(--space-1)]">
                {to?.upi ? (
                  <>
                    <dt className="text-[var(--ink-muted)]">UPI</dt>
                    <dd className="font-semibold break-all">{to.upi}</dd>
                  </>
                ) : null}
                {bank ? (
                  <>
                    <dt className="text-[var(--ink-muted)]">Account name</dt>
                    <dd>{bank.account_name}</dd>
                    <dt className="text-[var(--ink-muted)]">Account no.</dt>
                    <dd className="num font-semibold">{bank.account_number}</dd>
                    <dt className="text-[var(--ink-muted)]">IFSC</dt>
                    <dd className="num">{bank.ifsc}</dd>
                  </>
                ) : null}
              </dl>
            ) : (
              <p>Ask the office where to pay.</p>
            )}
          </ParentCard>
          ) : null}
        </div>
        <div className="grid gap-[var(--space-3)]">
          <ParentCard title="What is due" aside={lines.length ? <strong className="num">{`Due now ${whole(due)}`}</strong> : null}>
            {lines.length === 0 ? (
              <p>Nothing is due now. Thank you.</p>
            ) : (
              <ul className="grid">
                {lines.map((l) => (
                  <li key={l.charge_id} className="grid grid-cols-[1fr_auto] items-center gap-x-[var(--space-3)] gap-y-[var(--space-1)] border-t border-[var(--line)] py-[var(--space-2)] first:border-t-0 first:pt-0">
                    <span>
                      {SERVICE[l.service]} · {l.label}
                      {l.child_first_name ? ` · ${l.child_first_name}` : ""}
                    </span>
                    <span className="num text-right font-semibold">{whole(l.amount)}</span>
                    <span className="col-span-2">{l.state === "checking" ? <StatusChip state="waiting" words="Checking" compact /> : <StatusChip state="feeOverdue" words="Not paid" compact />}</span>
                  </li>
                ))}
              </ul>
            )}
          </ParentCard>
          {lines.length ? (
          <ParentCard title="After you pay">
            <p className="text-[var(--ink-muted)]">Send the screenshot here. The office checks it against the bank; until then it shows “Checking”.</p>
            <ClaimForm due={due} today={today} />
          </ParentCard>
          ) : null}
        </div>
      </div>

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
