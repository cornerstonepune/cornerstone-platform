import { ParentCard } from "@/components/parent-frame";
import { CueTile, DayTile } from "@/components/cue";
import { PaidSplit } from "@/components/share-bar";
import { StatusChip } from "@/components/status-chip";
import { ActionAnchor } from "@/components/ui/action";
import { rs } from "@/lib/money-format";
import { UPI_DAY_LIMIT, upiNote, upiPayLink, upiQr } from "@/lib/upi";
import type { FeeTerms, ParentAccount, ParentPay, ParentYear } from "../data";
import { ClaimForm } from "./claim-form";
import { CopyButton } from "./copy-button";

// The four cards a family pays from: this school year, how to pay, what is due, after you pay. /parent/pay and the pay link
// (/pay/<token>, ADR 0227) both show these, so what a parent sees is the same on either door.
const SERVICE = { school: "School", daycare: "Daycare", after_school: "Club", transport: "Transport" } as const;
const SERVICE_CUE = { school: "school", daycare: "daycare", after_school: "club", transport: "transport" } as const;
const whole = (n: number | string) => rs(n);
const ROW = "grid grid-cols-[auto_1fr] items-center gap-x-[var(--space-4)] gap-y-[var(--space-1)]";
const KEY = "text-[var(--ink-muted)]";
const VALUE = "flex flex-wrap items-center justify-between gap-x-[var(--space-2)]";

/** A charge not due yet that a family may pay ahead (ADR 0248 item 3): what is left of it after money already paid ahead. */
export type Upcoming = { id: string; label: string; child: string | null; on: string; amount: number };

/** The charges falling due by the end of next month, oldest first, less what the family has already paid ahead (`rows`: the whole
 *  statement, `pii.parent_statement`; money paid ahead is the credit left after every charge that is due). A daycare month
 *  booked on the 17th is due on the 31st: the family can pay it now. */
export function upcomingLines(rows: readonly { id: string; on: string; entry: "charge" | "payment"; label: string | null; child: string | null; charged: number; paid: number; due: boolean }[], today: string): Upcoming[] {
  // up to the last day of next month: a month booked in the window, and the next month's line due on its last day
  const [y, m] = today.split("-").map(Number);
  const horizon = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
  let cents = 0; // what is owed now: due charges less every payment (negative: paid ahead)
  for (const r of rows) if (r.due || r.entry === "payment") cents += Math.round((r.charged - r.paid) * 100);
  let ahead = Math.max(0, -cents);
  const out: Upcoming[] = [];
  const later = rows.filter((r) => r.entry === "charge" && !r.due && r.on <= horizon).sort((a, b) => (a.charged < 0 ? -1 : 0) - (b.charged < 0 ? -1 : 0) || a.on.localeCompare(b.on));
  for (const r of later) {
    let c = Math.round(r.charged * 100);
    if (c < 0) {
      ahead += -c;
      continue;
    }
    const used = Math.min(ahead, c);
    ahead -= used;
    c -= used;
    if (c > 0) out.push({ id: r.id, label: r.label ?? "", child: r.child, on: r.on, amount: c / 100 });
  }
  return out;
}

/** `token`: set on the pay link, so a claim sent from here is that link's parent's. `upcoming`: charges not due yet that may be
 *  paid ahead: always listed with their total (ADR 0280). How to pay is for what is due now, else for what is coming up; when both stand,
 *  the coming-up total has its own UPI link. */
export async function PayCards({ pay, account, today, token, terms = [], upcoming = [], years = [] }: { pay: ParentPay | null; account: ParentAccount | null; today: string; token?: string; terms?: FeeTerms[]; upcoming?: Upcoming[]; years?: ParentYear[] }) {
  const lines = pay?.lines ?? [];
  const ahead = upcoming;
  const total = (rows: readonly { amount: number }[]) => Math.round(rows.reduce((sum, l) => sum + Math.round(l.amount * 100), 0)) / 100;
  const payable = lines.length > 0 || ahead.length > 0;
  const to = pay?.pay_to ?? null;
  const ref = pay?.family_ref ?? "";
  const bank = to?.account_name && to.account_number && to.ifsc ? to : null; // config may hold only UPI, or only the bank
  const due = total(lines.length ? lines : ahead);
  const later = total(ahead);
  const care = lines.filter((l) => l.service === "daycare" || l.service === "after_school"); // once it falls due, still its own figure
  const owed = Number(account?.owed ?? 0);
  const balance = Number(account?.balance ?? 0);
  // paid is green; what remains is red while a line is not paid, amber when every line waits on the office's check, grey when nothing is due
  const rest = lines.some((l) => l.state === "not_paid") ? "act" : lines.length ? "wait" : "quiet";
  const on = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
  // above the daily UPI limit a filled-in UPI payment would fail: bank transfer only (the UPI id stays, with Copy)
  const link = to?.upi && due > 0 && due <= UPI_DAY_LIMIT ? upiPayLink(to, due, upiNote(ref)) : null;
  const laterLink = lines.length && to?.upi && later > 0 && later <= UPI_DAY_LIMIT ? upiPayLink(to, later, upiNote(ref)) : null;
  const qr = link ? await upiQr(link) : null;

  return (
    <>
      {/* two stacks, so a short card never leaves a hole beside a tall one (ADR 0213 rule 5) */}
      <div className="grid items-start gap-[var(--space-3)] md:grid-cols-2">
        <div className="grid gap-[var(--space-3)]">
          {/* one box per fee year: two years (and a daycare month) are never added up as "the year" (live review, 17-18 Dec) */}
          {account
            ? years.map((y) => (
                <ParentCard key={y.year_label} title={`Fees ${y.year_label}`} cue="fees">
                  <PaidSplit paid={rs(y.paid)} remainingWords="Still to pay" remaining={rs(Math.max(y.balance, 0))} credit={y.balance < 0 ? rs(-y.balance) : undefined} share={y.owed > 0 ? (y.paid / y.owed) * 100 : 100} rest={y.due_now > 0 ? rest : "quiet"} />
                  <dl className="grid grid-cols-[auto_1fr] gap-x-[var(--space-4)] gap-y-[var(--space-1)] border-t border-[var(--line)] pt-[var(--space-2)]">
                    <dt className="text-[var(--ink-muted)]">Charged</dt>
                    <dd className="num text-right">{rs(y.owed)}</dd>
                  </dl>
                </ParentCard>
              ))
            : null}
          {account && years.length === 0 ? (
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
              <p className="text-[var(--ink-muted)]">Pay in your own UPI or bank app.</p>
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
                    </div>
                  ) : null}
                  {to?.upi ? (
                    <dl className={ROW}>
                      <dt className={KEY}>UPI</dt>
                      <dd className={VALUE}>
                        <span className="font-semibold break-all">{to.upi}</span>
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
          <ParentCard title="What is due" cue="fees" aside={lines.length ? <strong className="num">{`Due now ${whole(due)}`}</strong> : ahead.length ? <strong className="num">{`Coming up ${whole(due)}`}</strong> : null}>
            {lines.length === 0 ? (
              <p>{ahead.length ? "Nothing is due now. Coming up, which you can pay now:" : "Nothing is due now. Thank you."}</p>
            ) : (
              <ul className="grid">
                {lines.map((l) => (
                  <li key={l.charge_id} className="grid grid-cols-[auto_1fr_auto] items-center gap-x-[var(--space-3)] gap-y-[var(--space-1)] border-t border-[var(--line)] py-[var(--space-2)] first:border-t-0 first:pt-0">
                    <CueTile cue={SERVICE_CUE[l.service]} quiet />
                    <span className="font-semibold">
                      {SERVICE[l.service]} · {l.label}
                      {l.child_first_name ? ` · ${l.child_first_name}` : ""}
                    </span>
                    <span className="num text-right font-semibold">{whole(l.amount)}</span>
                    <span className="col-span-2 col-start-2">{l.state === "checking" ? <StatusChip state="waiting" words="Checking" compact /> : <StatusChip state="feeOverdue" words="Not paid" compact />}</span>
                  </li>
                ))}
              </ul>
            )}
            {care.length && care.length < lines.length ? (
              <p className="border-t border-[var(--line)] pt-[var(--space-2)]">
                Of this, daycare and clubs <span className="num font-semibold">{whole(total(care))}</span>
              </p>
            ) : null}
            {ahead.length ? (
              <>
                {lines.length ? (
                  <p className={`${VALUE} border-t border-[var(--line)] pt-[var(--space-2)] font-semibold`}>
                    <span>Coming up, which you can pay now</span>
                    <span className="num">{whole(later)}</span>
                  </p>
                ) : null}
                <ul aria-label="Coming up" className="grid">
                  {ahead.map((l) => (
                    <li key={l.id} className="grid grid-cols-[auto_1fr_auto] items-center gap-x-[var(--space-3)] gap-y-[var(--space-1)] border-t border-[var(--line)] py-[var(--space-2)] first:border-t-0">
                      <DayTile date={l.on} />
                      <span className="grid">
                        <span className="font-semibold">
                          {l.label}
                          {l.child ? ` · ${l.child}` : ""}
                        </span>
                        <span className={KEY}>Due by {on(l.on)}</span>
                      </span>
                      <span className="num text-right font-semibold">{whole(l.amount)}</span>
                    </li>
                  ))}
                </ul>
                {laterLink ? (
                  <ActionAnchor kind="pay" href={laterLink} className="justify-self-start md:hidden">
                    {`Pay ${whole(later)} by UPI`}
                  </ActionAnchor>
                ) : null}
              </>
            ) : null}
            {years.length && !ahead.length && account?.next_due && balance > 0 ? (
              <p className="border-t border-[var(--line)] pt-[var(--space-2)] text-[var(--ink-muted)]">
                Next payment <span className="num font-semibold text-[var(--ink)]">{whole(account.next_amount ?? 0)}</span> on {on(account.next_due)}
              </p>
            ) : null}
          </ParentCard>
          {payable ? (
            <ParentCard title="After you pay" cue="upload">
              <p className="text-[var(--ink-muted)]">Send the screenshot here. The office checks it against the bank; until then it shows “Checking”.</p>
              <ClaimForm due={due} today={today} token={token} />
            </ParentCard>
          ) : null}
        </div>
      </div>
    </>
  );
}
