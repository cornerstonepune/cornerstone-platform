// A family's messages from the school (ADR 0243): every email and WhatsApp it was sent, newest first, on the family's page.
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";
import { messagesOfFamily } from "./data";

type Row = Awaited<ReturnType<typeof messagesOfFamily>>[number];
const WAY: Record<string, string> = { email: "Email", whatsapp: "WhatsApp" };
const STATE = {
  sent: ["done", "sent"],
  failed: ["overdue", "not sent"],
  queued: ["waiting", "waiting"],
  stopped: ["stopped", "stopped"],
} as const;

export async function FamilyMessages({ family }: { family: string }) {
  const rows = await messagesOfFamily(family);
  const cols: Column<Row>[] = [
    { key: "day", label: "Sent", keep: true, width: "7rem", value: (r) => r.sent_at ?? "", cell: (r) => (r.sent_at ? dateWords(r.sent_at.slice(0, 10)) : "") },
    { key: "title", label: "Message", keep: true, value: (r) => r.title },
    { key: "way", label: "By", width: "7rem", value: (r) => WAY[r.channel] ?? r.channel },
    { key: "state", label: "State", width: "7rem", value: (r) => r.state, cell: (r) => {
      const [state, words] = STATE[r.state as keyof typeof STATE] ?? STATE.queued;
      return <StatusChip state={state} words={words} compact />;
    } },
  ];
  return (
    <Section title="Messages from the school" count={rows.length} why="Every email and WhatsApp the school sent this family from Parents › Messages." label="Messages from the school">
      {rows.length ? <DataTable label="Messages from the school" columns={cols} rows={rows} rowKey={(r) => `${r.id}-${r.channel}-${r.sent_at}`} limit={rows.length} more={{ page: 1, href: () => "/messages" }} /> : <EmptyState>No message sent to this family yet.</EmptyState>}
    </Section>
  );
}
