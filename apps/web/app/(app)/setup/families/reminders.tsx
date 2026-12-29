import { DataTable } from "@/components/data-table";
import { EntityLink } from "@/components/entity-link";
import Link from "@/components/link";
import { ActionLink } from "@/components/ui/action";
import { rs } from "@/app/(app)/fees/data";
import type { Column } from "@/lib/ux-rules";
import type { FamilyLine } from "./data";

const HERE = "/setup/families";
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
const person = (first: string | null, last: string | null) => [first, last].filter(Boolean).join(" ");

/** The fee-reminder list for the ticked families: one WhatsApp chat each, opened by the office and sent by hand (nothing is sent
 *  from here; /fees/<family>/whatsapp asks the engine for the reminder and opens the parent's chat). A family with nothing due says so. */
export function Reminders({ families, close, name }: { families: FamilyLine[]; close: string; name: (f: FamilyLine) => string }) {
  // what is due by today, as the reminder itself says it: never what falls due later
  const due = (f: FamilyLine) => Object.values(f.money).reduce((t, m) => t + (m.balance > 0 ? Math.min(m.late, m.balance) : 0), 0);
  const cols: Column<FamilyLine>[] = [
    { key: "family", label: "Family", value: (f) => name(f), cell: (f) => <EntityLink kind="family" id={f.id}>{name(f)}</EntityLink> },
    { key: "parent", label: "Goes to", value: (f) => person(f.parents[0]?.first ?? null, f.parents[0]?.last ?? null) },
    { key: "due", label: "Due now", num: true, lead: true, width: "9rem", value: (f) => due(f), cell: (f) => (due(f) > 0 ? rs(due(f)) : <span className="text-[var(--state-ok)]">nothing due</span>) },
    {
      key: "open", label: "WhatsApp", keep: true, width: "13rem", value: (f) => f.id,
      cell: (f) => (due(f) > 0 ? <ActionLink kind="send" small href={`/fees/${f.id}/whatsapp`} target="_blank" rel="noopener">Open the chat</ActionLink> : <span className="text-[var(--ink-faint)]">nothing to send</span>),
    },
  ];
  return (
    <section aria-label="Fee reminders to send" className="grid gap-[var(--space-2)]">
      <h2 className="text-[length:var(--text-title-section)] font-semibold">
        Fee reminders to send <span className="text-[var(--ink-muted)]">{families.filter((f) => due(f) > 0).length}</span>
      </h2>
      <p className={MUTED}>
        Each opens the parent&rsquo;s WhatsApp chat with the reminder written in; you press send there. Nothing is sent from this page. <Link href={close}>Close the list</Link>
      </p>
      <DataTable label="Fee reminders to send" columns={cols} rows={families} rowKey={(f) => f.id} limit={Math.max(1, families.length)} more={{ page: 1, href: () => HERE }} />
    </section>
  );
}
