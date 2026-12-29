import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import Link from "@/components/link";
import { Notice } from "@/components/parts";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { ActionLink } from "@/components/ui/action";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { correctCharge, correctPayment, reversePayment } from "./[family]/actions";
import { oneAccount, wholeOf, type Line } from "./[family]/data";
import { SERVICE_WORDS, forWords } from "@/lib/fee-services";
import { ChangeLine } from "./change-line";
import { ROUTE, dmy, familyPayments, feeFamilies, newestPlan, planYears, reminder, rs, waHref, type FamilyPayment } from "./data";
import { FixPayment } from "./fix-payment";
import { PAY_REFUSED, PayForm } from "./pay-form";
import { PayWindow } from "./pay-window";
import { sendTo } from "./receipts/data";
import { ReceiptSend } from "./receipts/send-icons";
import { ChildMoney } from "./transport/child-money";

const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
/** Where a fee form sent from the family's own page answers. */
const here = (family: string) => `/setup/families/${family}?tab=fees`;

/** Record a payment on the family's own page: the same form as the Fees page, answered here. A refusal that is not the payment form's is said by the page. */
export async function RecordHere({ id, name, day, refused }: { id: string; name: string; day: string; refused?: string }) {
  const said = refused ? PAY_REFUSED[refused] : undefined;
  return (
    <PayWindow key={said ?? ""} title={`Payment from the ${name}`} open={Boolean(said)}>
      {said ? <Notice tone="terracotta" alert>{said} Nothing was recorded.</Notice> : null}
      <PayForm family={id} families={[]} years={await planYears()} day={day} to="family" twin={refused === "twin"} />
    </PayWindow>
  );
}

/** What is due now and one WhatsApp per parent with the reminder's words filled in (the site sends nothing). Says nothing when nothing is due. */
export async function RemindHere({ id, actor }: { id: string; actor: string }) {
  const got = await reminder(id, actor);
  if ("down" in got) return <p className={MUTED}>{got.down}</p>;
  if (got.state === "held") return <p className={MUTED}>No reminder yet: this family needs a check first.</p>;
  if (got.state !== "due") return null;
  return (
    <div role="group" aria-label="Remind about what is due" className="flex flex-wrap items-center gap-[var(--space-2)]">
      <span><strong className="num text-[var(--state-late)]">{got.due}</strong> is due now.</span>
      {got.reminders.map((r, i) => (
        <ActionLink key={r.wa_link} kind="send" icon="whatsapp" small href={waHref(id, i, got, r.wa_link)} target="_blank" rel="noopener">
          Remind {r.parent_first_name}
        </ActionLink>
      ))}
    </div>
  );
}

/** Every payment of one family, newest first, each with its receipt, the buttons that send it, and Fix. */
export async function FamilyPayments({ id }: { id: string }) {
  const [rows, send, years, plan] = await Promise.all([familyPayments(id), sendTo(id), planYears(), newestPlan()]);
  const families = plan ? await feeFamilies(plan) : [];
  const columns: Column<FamilyPayment>[] = [
    { key: "on", label: "Paid on", keep: true, width: "8rem", value: (p) => dmy(p.paidOn) },
    { key: "amount", label: "Amount", keep: true, num: true, width: "8rem", value: (p) => rs(p.amount) },
    { key: "for", label: "For", keep: true, width: "10rem", value: (p) => forWords(p.services) || null },
    { key: "how", label: "How", width: "12rem", value: (p) => [ROUTE[p.route] ?? p.route, p.reference].filter(Boolean).join(" · ") },
    {
      key: "receipt", label: "Receipt", keep: true, width: "10rem", value: (p) => p.receipt ?? (p.reversed ? "reversed" : "no receipt"),
      cell: (p) => (p.receipt ? <Link href={`/fees/receipts?r=${encodeURIComponent(p.receipt)}`}>{p.receipt}</Link> : <span className="text-[var(--ink-muted)]">{p.reversed ? "reversed" : "no receipt"}</span>),
    },
    {
      key: "send", label: "Send the receipt", keep: true, value: (p) => (p.receipt ? "Send" : null),
      cell: (p) => (p.receipt ? <ReceiptSend no={p.receipt} wa={p.route === "brought_forward" ? [] : send.parents} email={send.emailable} back={`/fees?drawer=${id}&tab=payments`} /> : null),
    },
    {
      key: "fix", label: "If it is wrong", keep: true, value: (p) => (p.reversed || p.route === "brought_forward" ? null : "Fix"),
      cell: (p) => (p.reversed || p.route === "brought_forward" ? null : p.part ? <span className={MUTED}>Part of {rs(p.whole)}, fixed on its first line</span> : <FixPayment p={wholeOf(p)} family={id} from={here(id)} families={families} years={years} reverse={reversePayment} correct={correctPayment} />),
    },
  ];
  return (
    <Section title="Payments" count={rows.length} label="Payments" why="Every payment from this family, newest first. One transfer for school fees and transport is a line, and a receipt, for each. WhatsApp opens the chat with the receipt's words filled in; email shows you the email before it goes. Fix puts a wrong payment right and keeps the old line.">
      {rows.length ? <DataTable label="Payments" columns={columns} rows={rows} rowKey={(p) => p.id} limit={rows.length} more={{ page: 1, href: () => "" }} /> : <EmptyState>No payment yet.</EmptyState>}
    </Section>
  );
}

/** What the family is charged, a fold a year with this year open, and Change on a line for whoever may change a fee; under it, each child's charges and transport. */
export async function FamilyCharges({ id, actor, years, today }: { id: string; actor: string; years: string[]; today: string }) {
  const [plan, may, ...accounts] = await Promise.all([newestPlan(), requireRight("fee_terms"), ...years.map((y) => oneAccount(id, actor, y))]);
  const got = accounts.filter((a) => a !== null);
  type Row = Line & { owed: number };
  const columns: Column<Row>[] = [
    { key: "child", label: "Child", keep: true, width: "10rem", value: (l) => l.child || "The family", cell: (l) => (l.child ? <EntityLink kind="child" id={l.childId}>{l.child}</EntityLink> : "The family") },
    { key: "line", label: "For", keep: true, value: (l) => l.label },
    { key: "due", label: "Due on", keep: true, width: "8rem", value: (l) => dmy(l.dueOn), cell: (l) => <span className="whitespace-nowrap">{dmy(l.dueOn)}</span> },
    { key: "amount", label: "Amount", keep: true, num: true, width: "8rem", value: (l) => rs(l.amount) },
    { key: "state", label: "Status", status: true, width: "9rem", value: (l) => (l.late ? "late" : null), cell: (l) => (l.late ? <StatusChip state="feeOverdue" compact /> : null) },
    ...(may
      ? [{ key: "change", label: "Change", keep: true, width: "7rem", value: (l: Row) => (l.kind === "benefit" || l.kind === "one_time" ? null : "Change"),
           cell: (l: Row) => (l.kind === "benefit" || l.kind === "one_time" ? null : <ChangeLine id={l.id} family={id} from={here(id)} amount={l.amount} owed={l.owed} label={l.label} action={correctCharge} />) }]
      : []),
  ];
  return (
    <>
      {got.length ? (
        <Section title="What is charged" label="What is charged" why="Every fee line as it stands now, school fees, transport, daycare and clubs each on their own. A changed or cancelled line is kept in the fee account's history." aside={<Link href={`/fees/${id}`}>Open the fee account</Link>}>
          <DataTable
            label="What is charged"
            columns={columns}
            rows={[]}
            rowKey={(l) => l.id}
            // a fold for each service of each year (ADR 0296): what is late in one never colours another
            folds={got.flatMap((a) => a.services.map((s) => ({
              key: `${a.year} ${s.service}`,
              open: got.length === 1 || a.year === plan?.label,
              head: <span><strong>{SERVICE_WORDS[s.service]} {a.year}</strong> <span className={MUTED}>{rs(s.owed)} charged, {s.balance > 0 ? `${rs(s.balance)} left` : "paid up"}</span></span>,
              rows: a.charges.filter((l) => l.service === s.service && !l.reverses && !l.reversedBy).map((l) => ({ ...l, owed: a.balance })),
            })))}
          />
        </Section>
      ) : null}
      {plan ? (
        <Section title="Add a charge or transport" label="Add a charge or transport" why={`A late fee, a one-time fee or a transport place, for ${plan.label}.`}>
          <ChildMoney family={id} year={plan.label} actor={actor} today={today} from={here(id)} />
        </Section>
      ) : null}
    </>
  );
}
