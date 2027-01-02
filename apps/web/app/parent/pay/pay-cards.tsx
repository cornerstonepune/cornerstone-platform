import { ParentCard } from "@/components/parent-frame";
import { CueTile, DayTile } from "@/components/cue";
import { PaidSplit } from "@/components/share-bar";
import { StatusChip } from "@/components/status-chip";
import { ActionAnchor } from "@/components/ui/action";
import { rs } from "@/lib/money-format";
import { UPI_DAY_LIMIT, upiNote, upiPayLink, upiQr } from "@/lib/upi";
import { COVERS, COVERS_WORDS, coversOf, FEE_SERVICES, SERVICE_WORDS, type Covers } from "@/lib/fee-services";
import type { DueLine, FeeTerms, ParentAccount, ParentPay, ParentFees } from "../data";
import { FeesBlock } from "../year-fees";
import { ClaimForm } from "./claim-form";
import { CopyButton } from "./copy-button";

// The four cards a family pays from: this school year, how to pay, what is due, after you pay. /parent/pay and the pay link
// (/pay/<token>, ADR 0227) both show these, so what a parent sees is the same on either door.
const SERVICE = { school: "School", daycare: "Daycare", after_school: "Club", transport: "Transport" } as const;
const SERVICE_CUE = { school: "school", daycare: "daycare", after_school: "club", transport: "transport" } as const;
const whole = (n: number | string) => rs(n);
const total = (rows: readonly { amount: number }[]) => Math.round(rows.reduce((sum, l) => sum + Math.round(l.amount * 100), 0)) / 100;
/** What is left to pay of some lines: never what the parent has sent and the office is checking. */
const leftOf = (rows: readonly { left: number }[]) => total(rows.map((l) => ({ amount: l.left })));
/** Under a list whose amounts are the fees themselves: how much of them is being checked, and what that leaves to pay. */
const Checked = ({ rows }: { rows: readonly DueLine[] }) => {
  const checking = total(rows.map((l) => ({ amount: l.checking })));
  if (!checking) return null;
  const left = leftOf(rows);
  return (
    <p className="m-0 font-semibold">
      {left > 0 ? <><span className="num">{whole(checking)}</span> is being checked, so <span className="num">{whole(left)}</span> is left to pay.</> : "The office is checking your payment for all of this. Nothing more to pay on it."}
    </p>
  );
};
const on = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
const ROW = "grid grid-cols-[auto_1fr] items-center gap-x-[var(--space-4)] gap-y-[var(--space-1)]";
const KEY = "text-[var(--ink-muted)]";
const VALUE = "flex flex-wrap items-center justify-between gap-x-[var(--space-2)]";

/** The lines of one list, school fees, transport, daycare and clubs apart (ADR 0296): each has its name and its own total once there is
 *  more than one. `coming`: not due yet, so a line says its day. `pay`: the UPI press for one of the three alone, under its last lines. */
function Lines({ lines, today, coming, pay }: { lines: readonly DueLine[]; today: string; coming?: boolean; pay?: (covers: Covers) => { href: string; words: string } | null }) {
  const groups = FEE_SERVICES.map((service) => ({ service, rows: lines.filter((l) => l.account === service).toSorted((a, b) => a.due_on.localeCompare(b.due_on) || a.label.localeCompare(b.label, "en", { numeric: true })) })).filter((g) => g.rows.length);
  return (
    <div className="grid gap-[var(--space-2)]">
      {groups.map(({ service, rows }, i) => {
        const covers = coversOf(service);
        const press = i === groups.findLastIndex((g) => coversOf(g.service) === covers) ? pay?.(covers) : null;
        return (
          <section key={service} aria-label={`${SERVICE_WORDS[service]}${coming ? " coming up" : ""}`} className="grid gap-[var(--space-1)]">
            {groups.length > 1 ? (
              <h3 className={`${VALUE} border-t border-[var(--line)] pt-[var(--space-2)] font-semibold`}>
                <span>{SERVICE_WORDS[service]}</span>
                <span className="num">{whole(total(rows))}</span>
              </h3>
            ) : null}
            <ul aria-label={coming ? "Coming up" : undefined} className="grid">
              {rows.map((l) => (
                <li key={l.charge_id} className="grid grid-cols-[auto_1fr_auto] items-center gap-x-[var(--space-3)] gap-y-[var(--space-1)] border-t border-[var(--line)] py-[var(--space-2)] first:border-t-0">
                  {coming ? <DayTile date={l.due_on} /> : <CueTile cue={SERVICE_CUE[l.service]} quiet />}
                  <span className="grid justify-items-start">
                    <span className="font-semibold">
                      {coming || groups.length > 1 ? "" : `${SERVICE[l.service]} · `}
                      {l.label}
                      {l.child_first_name ? ` · ${l.child_first_name}` : ""}
                    </span>
                    {coming || l.due_on > today ? <span className={KEY}>Due by {on(l.due_on)}</span> : null}
                    {l.checking > 0 && l.left > 0 ? <span className={KEY}>{whole(l.checking)} is being checked</span> : null}
                    {l.state === "checking" ? <StatusChip state="waiting" words="Checking" compact /> : coming ? null : <StatusChip state={l.due_on > today ? "feeSoon" : "feeOverdue"} words="Not paid" compact />}
                  </span>
                  <span className="num text-right font-semibold">{whole(l.amount)}</span>
                </li>
              ))}
            </ul>
            {press ? (
              <ActionAnchor kind="pay" href={press.href} className="justify-self-start md:hidden">
                {press.words}
              </ActionAnchor>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

/** `token`: set on the pay link, so a claim sent from here is that link's parent's. `pay.coming`: charges not due yet that may be
 *  paid ahead (ADR 0248 item 3): always listed with their total (ADR 0280). How to pay is for what is due now, else for what is coming up; when both stand,
 *  the coming-up total has its own UPI link. `invoice`: the lines are what an invoice asks for, some of them not due yet (ADR 0335). */
export async function PayCards({ pay, account, today, token, terms = [], fees = [], invoice }: { pay: ParentPay | null; account: ParentAccount | null; today: string; token?: string; terms?: FeeTerms[]; fees?: ParentFees[]; invoice?: boolean }) {
  const lines = pay?.lines ?? [];
  const ahead = pay?.coming ?? [];
  const payable = lines.length > 0 || ahead.length > 0;
  const to = pay?.pay_to ?? null;
  const ref = pay?.family_ref ?? "";
  const bank = to?.account_name && to.account_number && to.ifsc ? to : null; // config may hold only UPI, or only the bank
  const dueNow = leftOf(lines);
  const later = leftOf(ahead);
  const due = dueNow > 0 ? dueNow : later;
  // what a payment for one of the three alone would be: what is due of it, else what is coming; daycare and clubs with their coming month
  const parts = COVERS.flatMap((covers) => {
    const [now, next] = [lines, ahead].map((rows) => rows.filter((l) => l.covers === covers && l.left > 0));
    const rows = covers === "care" || !now.length ? [...now, ...next] : now;
    return rows.length ? [{ covers, amount: leftOf(rows) }] : [];
  });
  const owed = Number(account?.owed ?? 0);
  const balance = Number(account?.balance ?? 0);
  // paid is green; what remains is red while a line is not paid, amber when every line waits on the office's check, grey when nothing is due
  const rest = lines.some((l) => l.state === "not_paid") ? "act" : lines.length ? "wait" : "quiet";
  const sent = pay?.claims.find((c) => c.status === "submitted");
  const waiting = sent ? `We have your payment of ${rs(sent.amount)}, ref ${sent.reference}. The office is checking it. You don't need to send it again.` : undefined;
  // above the daily UPI limit a filled-in UPI payment would fail: bank transfer only (the UPI id stays, with Copy)
  const link = to?.upi && due > 0 && due <= UPI_DAY_LIMIT ? upiPayLink(to, due, upiNote(ref)) : null;
  const laterLink = dueNow > 0 && to?.upi && later > 0 && later <= UPI_DAY_LIMIT ? upiPayLink(to, later, upiNote(ref)) : null;
  // when more than one of the three is owed, each has its own UPI press beside the one for all of it
  const payFor = (rows: readonly DueLine[]) => (covers: Covers) => {
    const sum = leftOf(rows.filter((l) => l.covers === covers));
    return to?.upi && sum > 0 && rows.some((l) => l.covers !== covers && l.left > 0) && sum <= UPI_DAY_LIMIT ? { href: upiPayLink(to, sum, upiNote(ref)), words: `Pay ${whole(sum)} for ${COVERS_WORDS[covers].toLowerCase()}` } : null;
  };
  const qr = link ? await upiQr(link) : null;

  return (
    <>
      {/* two stacks, so a short card never leaves a hole beside a tall one (ADR 0213 rule 5); on a phone the screenshot follows how to pay */}
      <div className="grid items-start gap-[var(--space-3)] md:grid-cols-2">
        <div className="grid gap-[var(--space-3)]">
          {/* one box for each thing a year charges: two years, or school fees and daycare, are never added up (live review, 17-18 Dec; ADR 0296) */}
          {account
            ? fees.map((f) => <FeesBlock key={f.year_label + f.service} fees={f} region />)
            : null}
          {account && fees.length === 0 ? (
            <ParentCard title="Your fees" cue="fees">
              <PaidSplit paid={rs(account.paid)} remainingWords="Still to pay" remaining={rs(Math.max(balance, 0))} credit={balance < 0 ? rs(-balance) : undefined} share={owed > 0 ? (Number(account.paid) / owed) * 100 : 100} rest={rest} />
              <dl className="grid grid-cols-[auto_1fr] gap-x-[var(--space-4)] gap-y-[var(--space-1)] border-t border-[var(--line)] pt-[var(--space-2)]">
                <dt className="text-[var(--ink-muted)]">Fees raised</dt>
                <dd className="num text-right">{rs(account.owed)}</dd>
                <dt className="text-[var(--ink-muted)]">Paid</dt>
                <dd className="num text-right">{rs(account.paid)}</dd>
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
            <ParentCard key={`${t.child_first_name}${t.year_label}`} title={`${t.child_first_name ?? "Your child"}'s fee, ${t.year_label}`} cue="school">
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
          {payable ? (
            <ParentCard title="How to pay" cue="receipt">
              <p className="text-[var(--ink-muted)]">Pay in your own UPI or bank app. Then come back here and send the screenshot.</p>
              {to?.upi || bank ? (
                <>
                  {link ? (
                    <div className="grid justify-items-start gap-[var(--space-2)]">
                      <ActionAnchor kind="pay" primary href={link} className="md:hidden">
                        {`Pay ${whole(due)} by UPI`}
                      </ActionAnchor>
                      {qr ? (
                        <div className="hidden justify-items-start gap-[var(--space-1)] md:grid">
                          {/* eslint-disable-next-line @next/next/no-img-element -- a data picture made here; nothing to optimise */}
                          <img src={qr} alt={`UPI QR code for ${whole(due)}`} width={220} height={220} />
                          <p className="text-[var(--ink-muted)]">Scan with any UPI app on your phone</p>
                        </div>
                      ) : null}
                      <ActionAnchor kind="upload" href="#paid">
                        I have paid, send the screenshot
                      </ActionAnchor>
                    </div>
                  ) : null}
                  {to?.upi ? (
                    <dl className={ROW}>
                      <dt className={KEY}>UPI</dt>
                      <dd className={VALUE}>
                        <span className="min-w-0 flex-1 font-semibold break-all">{to.upi}</span>
                        <CopyButton value={to.upi} what="UPI ID" />
                      </dd>
                    </dl>
                  ) : null}
                  {due > UPI_DAY_LIMIT ? <p>UPI apps usually stop at ₹1,00,000 a day. For this amount, pay by bank transfer.</p> : null}
                  {bank ? (
                    <>
                      <h3 className="font-semibold">Pay by bank transfer (NEFT or IMPS)</h3>
                      <dl className={ROW}>
                        <dt className={KEY}>Account name</dt>
                        <dd>{bank.account_name}</dd>
                        <dt className={KEY}>Account no.</dt>
                        <dd className={VALUE}>
                          <span className="num font-semibold">{bank.account_number}</span>
                          <CopyButton value={bank.account_number} what="account number" />
                        </dd>
                        <dt className={KEY}>IFSC</dt>
                        <dd className={VALUE}>
                          <span className="num">{bank.ifsc}</span>
                          <CopyButton value={bank.ifsc} what="IFSC" />
                        </dd>
                        {ref ? (
                          <>
                            <dt className={KEY}>Reference</dt>
                            <dd className={VALUE}>
                              <span className="num font-semibold">{ref}</span>
                              <CopyButton value={ref} what="reference" />
                            </dd>
                          </>
                        ) : null}
                      </dl>
                      {ref ? <p className="text-[var(--ink-muted)]">Write this reference in the remarks</p> : null}
                    </>
                  ) : null}
                </>
              ) : (
                <p>Ask the office where to pay.</p>
              )}
            </ParentCard>
          ) : null}
        </div>
        <div className="grid gap-[var(--space-3)]">
          {payable ? (
            <div id="paid" className="scroll-mt-[var(--space-4)]">
              <ParentCard title="After you pay, send the screenshot" label="After you pay" cue="upload">
                <ol className="grid list-decimal gap-[var(--space-1)] pl-[var(--space-4)]">
                  <li>Choose the screenshot of your payment. We fill in what we can read from it.</li>
                  <li>Check the amount and the UTR, then press Send to the office.</li>
                  <li>The office checks it with the bank. Your receipt then shows on your family&apos;s page.</li>
                </ol>
                <p className="font-semibold">The school may not know you have paid until you send this.</p>
                <ClaimForm due={due} parts={parts} today={today} token={token} waiting={waiting} />
              </ParentCard>
            </div>
          ) : null}
          <ParentCard title={invoice ? "What to pay" : "What is due"} cue="fees" aside={lines.length ? <strong className="num">{`${invoice ? "To pay" : "Due now"} ${whole(total(lines))}`}</strong> : ahead.length ? <strong className="num">{`Coming up ${whole(total(ahead))}`}</strong> : null}>
            {lines.length === 0 ? (
              <p>{ahead.length ? "Nothing is due now. Coming up, which you can pay now:" : invoice ? "This is all paid. Thank you." : "Nothing is due now. Thank you."}</p>
            ) : (
              <>
                <Lines lines={lines} today={today} pay={payFor(lines)} />
                <Checked rows={lines} />
              </>
            )}
            {ahead.length ? (
              <>
                {lines.length ? (
                  <p className={`${VALUE} border-t border-[var(--line)] pt-[var(--space-2)] font-semibold`}>
                    <span>Coming up, which you can pay now</span>
                    <span className="num">{whole(total(ahead))}</span>
                  </p>
                ) : null}
                <Lines lines={ahead} today={today} coming pay={dueNow > 0 ? undefined : payFor(ahead)} />
                <Checked rows={ahead} />
                {laterLink ? (
                  <ActionAnchor kind="pay" href={laterLink} className="justify-self-start md:hidden">
                    {`Pay ${whole(later)} by UPI`}
                  </ActionAnchor>
                ) : null}
              </>
            ) : null}
            {!invoice && fees.length && !ahead.length && account?.next_due && balance > 0 ? (
              <p className="border-t border-[var(--line)] pt-[var(--space-2)] text-[var(--ink-muted)]">
                Next payment <span className="num font-semibold text-[var(--ink)]">{whole(account.next_amount ?? 0)}</span> on {on(account.next_due)}
              </p>
            ) : null}
          </ParentCard>
        </div>
      </div>
    </>
  );
}
