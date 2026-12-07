import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { DetailPanel } from "@/components/detail-panel";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { Receipt } from "@/components/receipt";
import { StatusChip } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { rupees } from "@/lib/money-format";
import { namesMayShow } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";
import { list, one, PER_PAGE, receiptsOn, type Row, yearTotals } from "./data";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/fees/receipts";
const ROUTE: Record<string, string> = { transfer: "Transfer", cheque: "Cheque", cash: "Cash" };

/** The office's WhatsApp link: the words are filled in, the site sends nothing. */
function whatsapp(phone: string, first: string, no: string, amount: number, paidOn: string, school: string): string {
  const digits = phone.replace(/\D/g, "");
  const to = digits.length === 12 && digits.startsWith("91") ? digits : `91${digits.slice(-10)}`;
  const text = `Dear ${first}, thank you. Receipt ${no} for ${rupees(amount)} received on ${dateWords(paidOn)}. ${school}`;
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}

export default async function Receipts({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Receipts" />;
  const q = await searchParams;
  const search = (q.q ?? "").trim().slice(0, 40);
  const page = Math.max(1, Math.floor(Number(q.page)) || 1);
  const [on, totals, { rows, of }, open] = await Promise.all([receiptsOn(), yearTotals(), list(search, page), q.r ? one(q.r, me.email) : null]);
  const at = (to: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: search || undefined, ...to })) if (v) p.set(k, v);
    return p.size ? `${HERE}?${p}` : HERE;
  };

  const columns: Column<Row>[] = [
    { key: "no", label: "Receipt", keep: true, value: (r) => r.no, cell: (r) => <Link href={at({ r: r.no, page: page > 1 ? String(page) : undefined })}>{r.no}</Link> },
    { key: "date", label: "Date", keep: true, value: (r) => dateWords(r.paidOn) },
    { key: "family", label: "Family", keep: true, value: (r) => r.family },
    { key: "amount", label: "Amount", keep: true, num: true, value: (r) => rupees(r.amount) },
    { key: "mode", label: "Mode", keep: true, value: (r) => ROUTE[r.route] ?? r.route },
    {
      key: "status", label: "Status", status: true, keep: true, value: (r) => r.status,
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
              <div className="grid gap-[var(--space-2)]">
                <Receipt r={open} />
                <div className="flex flex-wrap gap-[var(--space-1)]">
                  <Link href={`${HERE}/print?r=${encodeURIComponent(open.no)}`}>Print</Link>
                  {open.phone ? (
                    <a href={whatsapp(open.phone, open.first, open.no, open.amount, open.paidOn, open.school)} target="_blank" rel="noopener">
                      Send to {open.first} on WhatsApp
                    </a>
                  ) : (
                    <span>No parent&rsquo;s number on file</span>
                  )}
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
    <Screen stage="Fees" title="Receipts" purpose="Every numbered receipt the school has made: find one, print it, or send it to the parent on WhatsApp." next={null} panel={panel}>
      <p>
        <strong>
          {totals.n} receipts this year, {rupees(totals.sum)} received
        </strong>
      </p>
      <FilterBar action={HERE} filters={[]} search={{ name: "q", value: search, placeholder: "Receipt number or family", label: "Search receipts" }} keep={{ r: open?.no }} />
      {rows.length ? (
        <DataTable label="Receipts" columns={columns} rows={rows} rowKey={(r) => r.no} limit={PER_PAGE} more={{ page, href: (to: number) => at({ r: open?.no, page: String(to) }, ), of }} selected={(r) => r.no === open?.no} />
      ) : (
        <EmptyState>{on ? "No receipt matches." : "Receipts are not switched on yet: none has been made."}</EmptyState>
      )}
    </Screen>
  );
}
