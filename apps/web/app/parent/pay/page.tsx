import { ParentFrame } from "@/components/parent-frame";
import { Notice } from "@/components/parts";
import { PaidSplit } from "@/components/share-bar";
import { StatusChip } from "@/components/status-chip";
import { rupees } from "@/lib/money-format";
import { parentPage } from "@/lib/parent-session";
import { parentAccount, parentPay } from "../data";
import { ClaimForm } from "./claim-form";
import { schoolToday } from "@/lib/school-clock";

// SO-care frame 6, /parent/pay (drawing design/wireframes/SO-care.html#p6; ticket #1136; ADR 0159 item 6, ADR 0169): what is due now,
// where to pay (config fees.pay_to), and "After you pay": the claim with its screenshot. A claim moves no balance.
const SERVICE = { school: "School", daycare: "Daycare", after_school: "Club", transport: "Transport" } as const;

export default async function ParentPayPage() {
  const me = await parentPage();
  const [pay, account] = await Promise.all([parentPay(me.id), parentAccount(me.id)]);
  const lines = pay?.lines ?? [];
  const to = pay?.pay_to ?? null;
  const bank = to?.account_name && to.account_number && to.ifsc ? to : null; // config may hold only UPI, or only the bank
  const due = Math.round(lines.reduce((sum, l) => sum + Math.round(l.amount * 100), 0)) / 100;
  const newest = pay?.claims[0];
  // paid is green; what remains is red while a line is not paid, amber when every line waits on the office's check
  const rest = lines.some((l) => l.state === "not_paid") ? "act" : "wait";
  const owed = Number(account?.owed ?? 0);
  const today = await schoolToday();

  return (
    <ParentFrame me={me}>
      <h1 className="text-[length:var(--text-title-page)] leading-tight">Pay the school</h1>
      <p className="b-muted">No payment gateway: pay in your own UPI or bank app, then send the screenshot here.</p>
      {newest?.status === "rejected" ? (
        <Notice tone="terracotta">
          The office could not accept your payment of {rupees(newest.amount).replace(/\.00$/, "")}. “{newest.reason}” {lines.length > 0 ? "Send it again with the right reference, or message" : "Message"} the school on WhatsApp.
        </Notice>
      ) : null}
      {lines.length === 0 ? (
        <p>Nothing is due now. Thank you.</p>
      ) : (
        <>
          {account ? <div className="mb-[var(--space-3)]"><PaidSplit paid={rupees(account.paid)} remainingWords="Balance" remaining={rupees(Math.max(Number(account.balance), 0))} share={owed > 0 ? (Number(account.paid) / owed) * 100 : 100} rest={rest} /></div> : null}
          <h2 className="text-title-section">Due now</h2>
          <ul className="flex flex-col gap-[var(--space-2)]">
            {lines.map((l) => (
              <li key={l.charge_id} className="flex flex-wrap items-center justify-between gap-[var(--space-1)]">
                <span>
                  {SERVICE[l.service]} · {l.label}
                  {l.child_first_name ? ` · ${l.child_first_name}` : ""}
                </span>
                <span>{rupees(l.amount).replace(/\.00$/, "")}</span>
                {l.state === "checking" ? <StatusChip state="waiting" words="Checking" /> : <StatusChip state="feeOverdue" words="Not paid" />}
              </li>
            ))}
          </ul>
          <p>
            <strong>{`Due now ${rupees(due).replace(/\.00$/, "")}`}</strong>
          </p>
          <h2 className="text-title-section">Pay to</h2>
          {to?.upi ? <p>UPI {to.upi}</p> : null}
          {bank ? (
            <p>
              Net banking: {bank.account_name} · a/c {bank.account_number} · IFSC {bank.ifsc}
            </p>
          ) : null}
          {!to?.upi && !bank ? <p>Ask the office where to pay.</p> : null}
          <h2 className="text-title-section">After you pay</h2>
          <ClaimForm due={due} today={today} />
          <p className="b-muted b-label">The office checks this against the bank. Until then it shows “Checking”.</p>
        </>
      )}
    </ParentFrame>
  );
}
