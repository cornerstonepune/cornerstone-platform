import { requireRight } from "@/lib/rights";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { DetailPanel } from "@/components/detail-panel";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { Receipt } from "@/components/receipt";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { requireStaff } from "@/lib/auth";
import { rupees } from "@/lib/money-format";
import { namesMayShow } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";
import { list, mobile, one, PER_PAGE, receiptsOn, type Row, yearOther, yearTotals } from "./data";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/fees/receipts";
const ROUTE: Record<string, string> = { transfer: "Transfer", cheque: "Cheque", cash: "Cash" };
const mode = (r: Row) => (r.route === "cheque" && r.bank ? `Cheque · ${r.bank}` : (ROUTE[r.route] ?? r.route));

/** The office's WhatsApp link: the words are filled in, the site sends nothing. */
function whatsapp(phone: string, first: string, no: string, amount: number, paidOn: string, school: string): string {
  const to = mobile(phone) as string;
  const text = `Dear ${first}, thank you. Receipt ${no} for ${rupees(amount)} received on ${dateWords(paidOn)}. ${school}`;
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}

export default async function Receipts({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Receipts" />;
  if (!(await requireRight("receipts"))) return <NotYours what="Receipts" right />;
  const q = await searchParams;
  const search = (q.q ?? "").trim().slice(0, 40);
  const page = Math.max(1, Math.floor(Number(q.page)) || 1);
  const [on, totals, other, { rows, of }, open] = await Promise.all([receiptsOn(), yearTotals(), yearOther(), list(search, page), q.r ? one(q.r, me.email) : null]);
  const at = (to: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: search || undefined, ...to })) if (v) p.set(k, v);
    return p.size ? `${HERE}?${p}` : HERE;
  };

  const made = totals.n + other.cancelled;

  const columns: Column<Row>[] = [
    { key: "no", label: "Receipt", keep: true, width: "9rem", value: (r) => r.no, cell: (r) => <Link href={at({ r: r.no, page: page > 1 ? String(page) : undefined })}>{r.no}</Link> },
    { key: "date", label: "Date", keep: true, width: "8rem", value: (r) => dateWords(r.paidOn) },
    { key: "family", label: "Family", keep: true, value: (r) => r.family || "—" },
    { key: "amount", label: "Amount", keep: true, width: "8rem", num: true, value: (r) => rupees(r.amount) },
    { key: "mode", label: "Mode", keep: true, width: "9rem", value: mode },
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
        closeHref: at({ page: page > 1 ? String(page) : undefined }),
        tabs: [
          {
            key: "receipt",
            label: "Receipt",
            body: (
              <div className="grid grid-cols-[minmax(0,1fr)] gap-[var(--space-2)]">
                <Receipt r={open} />
                <div className="flex items-stretch gap-[var(--space-2)]">
                  {open.phone && mobile(open.phone) ? (
                    <Button asChild icon="send" className="min-w-0 shrink whitespace-normal text-center">
                      <a href={whatsapp(open.phone, open.first, open.no, open.amount, open.paidOn, open.school)} target="_blank" rel="noopener">
                        Send to {open.first} on WhatsApp
                      </a>
                    </Button>
                  ) : (
                    <span>No parent&rsquo;s number on file</span>
                  )}
                  <Button asChild variant="secondary" className="shrink-0">
                    <Link href={`${HERE}/print?r=${encodeURIComponent(open.no)}`}>Print</Link>
                  </Button>
                </div>
              </div>
            ),
          },
        ],
      }}
      summary={{ title: "Receipts", stats: [] }}
    />
  ) : undefined;

  return (
    <Screen stage="Fees" title="Receipts" purpose="Receipts are made by themselves when a payment is recorded on Fees: there is nothing to upload here. Find one, print it, or send it to the parent on WhatsApp." next={null} panel={panel}>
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
              <Button asChild variant="outline" size="sm"><Link href={at({ r: r.no, page: page > 1 ? String(page) : undefined })}>Open</Link></Button>
              <Button asChild variant="outline" size="sm"><Link href={`${HERE}/print?r=${encodeURIComponent(r.no)}`}>Print</Link></Button>
            </>
          )}
          columns={columns} rows={rows} rowKey={(r) => r.no} limit={PER_PAGE} more={{ page, href: (to: number) => at({ r: open?.no, page: String(to) }, ), of }} selected={(r) => r.no === open?.no} />
      ) : (
        on ? (
          <EmptyState next={{ href: "/fees?drawer=new", label: "Record a payment" }}>
            {search ? "No receipt matches. " : ""}Receipts appear here when a payment is recorded on Fees.
          </EmptyState>
        ) : (
          <EmptyState>Receipts are switched off until the office turns them on. Payments recorded on Fees get no receipt until then.</EmptyState>
        )
      )}
    </Screen>
  );
}
