import { ShareBar } from "@/components/share-bar";
import { StatusChip } from "@/components/status-chip";
import { rs } from "@/lib/money-format";
import { SERVICE_WORDS } from "@/lib/fee-services";
import type { ParentFees } from "./data";

const PAPER = {
  ok: "border-[var(--state-ok)] bg-[var(--state-ok-bg)]",
  late: "border-[var(--state-late)] bg-[var(--state-late-bg)]",
  wait: "border-[var(--state-wait)] bg-[var(--state-wait-bg)]",
  quiet: "border-[var(--line)] bg-[var(--ground)]",
} as const;

/** One thing one year charges (school fees, transport, daycare or clubs; ADR 0296), on its own paper (Nimish 24 Dec 2026: "clearly shown differently for both years; 26-27 should be green, 27-28 should be
 *  red"): green when it is paid, red when some of it is due now, plain when nothing of it is due yet. What is due now and what
 *  comes later are two figures, so a whole year never reads as late. Home and Fees draw the same block; two are never added up.
 *  What the parent has sent and the office is checking is a figure of its own and out of what is to pay: amber when that is all of it.
 *  `region`: a landmark of its own (the Fees page); inside Home's Fees card it is a group. */
export function FeesBlock({ fees: y, region }: { fees: ParentFees; region?: boolean }) {
  const later = Math.max(0, Math.round((y.balance - y.due_now) * 100) / 100);
  const toPay = Math.round((y.due_now - y.checking) * 100) / 100;
  const state = toPay > 0 ? "late" : y.checking > 0 ? "wait" : y.balance <= 0 ? "ok" : "quiet";
  const title = `${SERVICE_WORDS[y.service]} ${y.year_label}`;
  const Box = region ? "section" : "div";
  const figure = (label: string, amount: number, ink: string) => (
    <div className="grid">
      <dt className="text-[length:var(--text-secondary)] text-[var(--ink-muted)]">{label}</dt>
      <dd className={`num text-[length:var(--text-figure)] font-semibold ${ink}`}>{rs(amount)}</dd>
    </div>
  );
  return (
    <Box role={region ? undefined : "group"} aria-label={title} data-fees-state={state} className={`grid gap-[var(--space-2)] rounded-[var(--radius-control)] border p-[var(--space-3)] ${PAPER[state]}`}>
      <div className="flex flex-wrap items-center justify-between gap-[var(--space-2)]">
        <h3 className="font-semibold">{title}</h3>
        {state === "ok" ? (
          <StatusChip state="feePaid" words="Fully paid" compact />
        ) : state === "late" ? (
          <StatusChip state="feeOverdue" words="Due now" compact />
        ) : state === "wait" ? (
          <StatusChip state="waiting" words="Checking" compact />
        ) : (
          <StatusChip state="notYet" words="not due yet" compact />
        )}
      </div>
      <dl className="flex flex-wrap gap-x-[var(--space-5)] gap-y-[var(--space-1)]">
        {toPay > 0 ? figure("To pay now", toPay, "text-[var(--state-late)]") : null}
        {y.checking > 0 ? figure("Being checked", y.checking, "text-[var(--state-wait)]") : null}
        {later > 0 ? figure("Later", later, "text-[var(--ink)]") : null}
        {y.balance < 0 ? figure("In credit", -y.balance, "text-[var(--state-ok)]") : null}
        {figure("Paid", y.paid, y.paid > 0 ? "text-[var(--state-ok)]" : "text-[var(--ink-muted)]")}
      </dl>
      {/* the track keeps its grey: a state's own tint would vanish on the block's paper; nothing paid is no bar */}
      {y.paid > 0 ? <ShareBar share={y.owed > 0 ? (y.paid / y.owed) * 100 : 100} big label={`${rs(y.paid)} of ${rs(y.owed)} paid`} /> : null}
      <p className="text-[length:var(--text-secondary)] text-[var(--ink-muted)]">
        The bill is <span className="num">{rs(y.owed)}</span>
        {y.due_now > 0 && later > 0 && y.paid > 0 ? <>, <span className="num">{rs(y.balance)}</span> still to pay</> : null}.
        {y.due_now <= 0 && y.next_due && y.next_amount > 0 ? <> Next: <span className="num">{rs(y.next_amount)}</span> on {new Date(`${y.next_due}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" })}.</> : null}
      </p>
    </Box>
  );
}
