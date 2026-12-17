import { Crumbs } from "@/components/crumbs";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { StatTiles } from "@/components/stat-tile";
import { Button } from "@/components/ui/button";
import { requireStaff } from "@/lib/auth";
import { rupees } from "@/lib/money-format";
import { namesMayShow } from "@/lib/queries-coordinator";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";
import { emailAll } from "../actions";
import { emailOn, type SendRow, toSend } from "../data";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/fees/receipts/send";

// Send receipts (ADR 0252): every standing receipt with what has been sent. Email goes in one press (the engine sends each parent
// their receipt as a PDF, only while receipt emails are switched on). WhatsApp carries no file, so each chat is opened by hand, one
// button per parent: the office presses send in WhatsApp, a few dozen a day.
export default async function SendReceipts({ searchParams }: Props) {
  await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Receipts" />;
  if (!(await requireRight("receipts"))) return <NotYours what="Receipts" right />;
  const q = await searchParams;
  const said = (q.said ?? "").slice(0, 300);
  const [rows, on] = await Promise.all([toSend(), emailOn()]);
  const unsent = rows.filter((r) => !r.sent).length;
  const emailed = rows.filter((r) => r.sent?.includes("emailed")).length;
  const opened = rows.filter((r) => r.sent?.includes("WhatsApp")).length;
  const noEmail = rows.filter((r) => !r.parents.some((p) => p.email)).length;

  const columns: Column<SendRow>[] = [
    { key: "no", label: "Receipt", keep: true, width: "10rem", value: (r) => r.no, cell: (r) => <Link href={`/fees/receipts?r=${encodeURIComponent(r.no)}`}>{r.no}</Link> },
    { key: "family", label: "Family", keep: true, value: (r) => r.family || "—", cell: (r) => (r.family ? <EntityLink kind="family" id={r.familyId}>{r.family}</EntityLink> : "—") },
    { key: "date", label: "Date", width: "8rem", value: (r) => (r.basis ? `By ${dateWords(r.knownBy ?? r.paidOn)}` : dateWords(r.paidOn)) },
    { key: "amount", label: "Amount", keep: true, width: "8rem", num: true, value: (r) => rupees(r.amount) },
    { key: "email", label: "Email", width: "6rem", value: (r) => (r.parents.some((p) => p.email) ? "On file" : "None") },
    { key: "sent", label: "Sent", keep: true, width: "11rem", value: (r) => r.sent ?? "Not yet" },
  ];

  return (
    <Screen
      stage="Fees"
      title="Send receipts"
      purpose="Email every receipt in one press, or open each family's WhatsApp chat with the receipt's words filled in."
      trail={<Crumbs parts={[{ label: "Fees", href: "/fees" }, { label: "Receipts", href: "/fees/receipts" }]} here="Send" />}
      next={null}
      action={
        <form action={emailAll}>
          <Button type="submit" icon="send">Email all not yet emailed</Button>
        </form>
      }
    >
      {said ? <p className="m-0 mb-[var(--space-2)]" role="status"><strong>{said}</strong></p> : null}
      {on ? null : (
        <p className="m-0 mb-[var(--space-2)]">
          Receipt emails are switched off: emails wait in the queue until an owner switches them on. Use Email me a test on any receipt first.
        </p>
      )}
      <StatTiles
        label="Receipts sent"
        stats={[
          { id: "unsent", line: "Not sent yet", n: unsent, icon: "late", tone: unsent ? "wait" : "quiet" },
          { id: "emailed", line: "Emailed", n: emailed, icon: "done", tone: "ok" },
          { id: "opened", line: "WhatsApp opened", n: opened, icon: "send", tone: "quiet" },
          { id: "noemail", line: "No email on file", n: noEmail, icon: "to-confirm", tone: "quiet" },
        ]}
      />
      {rows.length ? (
        <DataTable
          label="Receipts to send"
          tableClass="words"
          actionsWidth="12rem"
          actions={(r) => (
            // one parent's button under the other (17 Dec live check: side by side, two long first names ran 20-100px out of the cell)
            <span className="grid justify-items-end gap-[var(--space-1)]">
              {r.parents.filter((p) => p.mobile).map((p) => (
                <Button key={p.id} asChild variant="outline" size="sm">
                  <a className="max-w-full whitespace-normal [overflow-wrap:anywhere]" href={`/fees/receipts/whatsapp?r=${encodeURIComponent(r.no)}&parent=${p.id}`} target="_blank" rel="noopener">WhatsApp {p.first}</a>
                </Button>
              ))}
            </span>
          )}
          columns={columns}
          rows={rows}
          rowKey={(r) => r.no}
          limit={Math.max(1, rows.length)}
          more={{ page: 1, href: () => HERE }}
        />
      ) : (
        <EmptyState>No receipts yet. Receipts appear when a payment is recorded on Fees.</EmptyState>
      )}
    </Screen>
  );
}
