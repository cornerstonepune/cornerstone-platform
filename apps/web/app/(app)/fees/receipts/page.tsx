import { requireRight } from "@/lib/rights";
import { Crumbs } from "@/components/crumbs";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { DetailPanel } from "@/components/detail-panel";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import { FilterBar } from "@/components/filter-bar";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { Receipt, whenWords } from "@/components/receipt";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { ActionLink } from "@/components/ui/action";
import { requireStaff } from "@/lib/auth";
import { rupees } from "@/lib/money-format";
import { namesMayShow } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";
import { emailReceipt, testReceipt } from "./actions";
import { list, mobile, one, receiptsOn, type Row, whatsapp, yearOther, yearTotals } from "./data";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/fees/receipts";
const ROUTE: Record<string, string> = { transfer: "Transfer", cheque: "Cheque", cash: "Cash" };
const mode = (r: Row) => (r.basis === "school_records" ? "School records" : r.route === "cheque" && r.bank ? `Cheque · ${r.bank}` : (ROUTE[r.route] ?? r.route));

export default async function Receipts({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Receipts" />;
  if (!(await requireRight("receipts"))) return <NotYours what="Receipts" right />;
  const q = await searchParams;
  const search = (q.q ?? "").trim().slice(0, 40);
  const said = (q.said ?? "").slice(0, 300);
  const [on, totals, other, { rows }, open] = await Promise.all([receiptsOn(), yearTotals(), yearOther(), list(search), q.r ? one(q.r, me.email) : null]);
  const at = (to: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: search || undefined, ...to })) if (v) p.set(k, v);
    return p.size ? `${HERE}?${p}` : HERE;
  };

  const made = totals.n + other.cancelled;

  const columns: Column<Row>[] = [
    { key: "no", label: "Receipt", keep: true, width: "9rem", value: (r) => r.no, cell: (r) => <Link href={at({ r: r.no })}>{r.no}</Link> },
    { key: "date", label: "Date", keep: true, width: "8rem", value: (r) => (r.basis ? `By ${dateWords(r.knownBy ?? r.paidOn)}` : dateWords(r.paidOn)) },
    { key: "family", label: "Family", keep: true, value: (r) => r.family || "—", cell: (r) => (r.family ? <EntityLink kind="family" id={r.familyId}>{r.family}</EntityLink> : "—") },
    { key: "amount", label: "Amount", keep: true, width: "8rem", num: true, value: (r) => rupees(r.amount) },
    { key: "mode", label: "Mode", keep: true, width: "9rem", value: mode },
    { key: "sent", label: "Sent", width: "11rem", value: (r) => r.sent ?? "—" },
    {
      key: "status", label: "Status", status: true, keep: true, width: "9rem", value: (r) => r.status,
      cell: (r) => <StatusChip state={r.status === "issued" ? "done" : r.status === "cancelled" ? "notDone" : "waiting"} words={r.status === "cheque_waiting" ? "cheque waiting" : r.status} compact />,
    },
  ];

  const panel = open ? (
    <DetailPanel
      open={{
        key: `receipt:${open.no}`,
        kind: "note",
        icon: "money",
        title: open.no,
        closeHref: at({}),
        tabs: [
          {
            key: "receipt",
            label: "Receipt",
            body: (
              <div className="grid grid-cols-[minmax(0,1fr)] gap-[var(--space-2)]">
                <Receipt r={open} />
                {said ? <p className="m-0" role="status">{said}</p> : null}
                <div className="flex flex-wrap items-stretch gap-[var(--space-2)]">
                  {open.parents.filter((p) => mobile(p.phone)).map((p) => (
                    <Button key={p.id} asChild icon="send" className="min-w-0 shrink whitespace-normal text-center">
                      <a href={whatsapp(p.phone as string, p.first, open, open.school)} target="_blank" rel="noopener">
                        Send to <EntityLink kind="family" id={open.link.family} inside>{p.first}</EntityLink> on WhatsApp
                      </a>
                    </Button>
                  ))}
                  {open.parents.some((p) => p.email) ? (
                    <form action={emailReceipt}>
                      <input type="hidden" name="r" value={open.no} />
                      <Button type="submit" icon="send" variant="secondary">Email to parents</Button>
                    </form>
                  ) : null}
                  <form action={testReceipt}>
                    <input type="hidden" name="r" value={open.no} />
                    <Button type="submit" variant="outline">Email me a test</Button>
                  </form>
                  <Button asChild variant="secondary" className="shrink-0">
                    <Link href={`${HERE}/print?r=${encodeURIComponent(open.no)}`}>Print</Link>
                  </Button>
                </div>
                <p className="m-0 text-[length:var(--text-secondary)]">
                  {open.parents.some((p) => mobile(p.phone)) ? "" : "No parent's mobile on file. "}
                  {open.parents.some((p) => p.email) ? "" : "No parent's email on file. "}
                  {open.sent ? `So far: ${open.sent}.` : "Not sent yet."} {whenWords(open)}.
                </p>
              </div>
            ),
          },
        ],
      }}
      summary={{ title: "Receipts", stats: [] }}
    />
  ) : undefined;

  return (
    <Screen stage="Fees" title="Receipts" purpose="Made when a payment is recorded on Fees. Find a receipt, print it, or send it on WhatsApp or by email."
      action={<ActionLink kind="send" href={`${HERE}/send`}>Send receipts</ActionLink>} trail={<Crumbs parts={[{ label: "Fees", href: "/fees" }]} here="Receipts" />} next={null} panel={panel}>
      <p className="m-0 mb-[var(--space-2)]">
        <strong>
          {made} receipts this year: {rupees(totals.sum)} received
          {other.waiting ? `, ${rupees(totals.waitingSum)} in ${other.waiting} ${other.waiting === 1 ? "cheque" : "cheques"} still to clear` : ""}.
        </strong>
      </p>
      <StatTiles
        label="Receipts this year"
        stats={[
          { id: "made", line: "Receipts this year", n: made, icon: "money", tone: "quiet" },
          { id: "received", line: "Received", value: rupees(totals.sum), icon: "done", tone: "ok" },
          { id: "waiting", line: "Cheques waiting to clear", n: other.waiting, icon: "to-confirm", tone: other.waiting ? "wait" : "quiet" },
          { id: "cancelled", line: "Cancelled", n: other.cancelled, icon: "late", tone: "quiet" },
        ]}
      />
      <FilterBar action={HERE} filters={[]} search={{ name: "q", value: search, placeholder: "Receipt number or family", label: "Search receipts", wide: true }} keep={{ r: open?.no }} />
      {rows.length ? (
        <DataTable
          label="Receipts"
          tableClass="words"
          actionsWidth="11rem"
          actions={(r) => (
            <>
              <Button asChild variant="outline" size="sm"><Link href={at({ r: r.no })}>Open</Link></Button>
              <Button asChild variant="outline" size="sm"><Link href={`${HERE}/print?r=${encodeURIComponent(r.no)}`}>Print</Link></Button>
            </>
          )}
          columns={columns} rows={rows} rowKey={(r) => r.no} limit={Math.max(1, rows.length)} more={{ page: 1, href: () => at({ r: open?.no }) }} selected={(r) => r.no === open?.no} />
      ) : (
        on ? (
          <EmptyState action={<ActionLink kind="pay" href="/fees?drawer=new">Record a payment</ActionLink>}>
            {search ? "No receipt matches. " : ""}Receipts appear here when a payment is recorded on Fees.
          </EmptyState>
        ) : (
          <EmptyState>Receipts are switched off until the office turns them on. Payments recorded on Fees get no receipt until then.</EmptyState>
        )
      )}
    </Screen>
  );
}
