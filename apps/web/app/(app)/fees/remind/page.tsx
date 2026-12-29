import { Screen } from "@/components/app-frame";
import { Crumbs } from "@/components/crumbs";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import { NotYours } from "@/components/not-yours";
import { ActionLink } from "@/components/ui/action";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { feeFamilies, newestPlan, reminder, waHref, type Reminder } from "../data";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** More than this is a day's sending, not one sitting: WhatsApp's safe pace is about 30–40 chats a day. */
const MOST = 40;
type Row = { id: string; name: string; got: Reminder | { down: string } };
const STATE: Record<Reminder["state"], string> = { due: "", held: "Held: needs a check first", "nothing due": "Nothing is due now", "no phone": "No parent's phone on record" };

// Remind many (ADR 0213 P4): the families ticked on the Fees list, each with its WhatsApp chat ready, opened by hand one by one.
// Nothing is sent from the console (Nimish, 9 Dec): each link opens WhatsApp with the engine's message, and the office presses send there.
export default async function RemindPage({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Fees" />;
  if (!(await requireRight("fees"))) return <NotYours what="Fees" right />;
  const q = await searchParams;
  const ids = [...new Set([q.family ?? []].flat().filter((f) => UUID.test(f)))].slice(0, MOST);
  const plan = await newestPlan(undefined);
  const names = new Map((plan ? await feeFamilies(plan) : []).map((f) => [f.id, f.name]));
  const rows: Row[] = await Promise.all(ids.map(async (id) => ({ id, name: names.get(id) ?? "Family", got: await reminder(id, me.email) })));
  const ready = rows.filter((r) => "reminders" in r.got && r.got.state === "due").length;
  const columns: Column<Row>[] = [
    { key: "family", width: "16rem", label: "Family", keep: true, value: (r) => r.name, cell: (r) => <EntityLink kind="family" id={r.id}>{r.name}</EntityLink> },
    { key: "due", width: "9rem", label: "Due now", num: true, keep: true, value: (r) => ("reminders" in r.got && r.got.state === "due" ? r.got.due : null) },
    {
      key: "chat", label: "WhatsApp", keep: true, value: (r) => ("down" in r.got ? r.got.down : r.got.state),
      cell: (r) =>
        "down" in r.got ? (
          <span className="text-[var(--state-late)]">{r.got.down}</span>
        ) : r.got.state === "due" ? (
          <span className="flex flex-wrap gap-[var(--space-2)]">
            {r.got.reminders.map((p, i) => (
              <ActionLink key={p.wa_link} kind="send" small href={waHref(r.id, i, r.got, p.wa_link)} target="_blank" rel="noopener" aria-label={`WhatsApp ${p.parent_first_name}`}>
                WhatsApp {p.parent_first_name}
              </ActionLink>
            ))}
          </span>
        ) : (
          <span className="text-[var(--ink-muted)]">{STATE[r.got.state]}</span>
        ),
    },
  ];
  return (
    <Screen
      stage=""
      title="Remind on WhatsApp"
      purpose="Open each chat, check the message, press send in WhatsApp. Nothing is sent from here."
      trail={<Crumbs parts={[{ label: "Fees", href: "/fees" }]} here="Remind" />}
    >
      {rows.length ? (
        <>
          <p>
            <strong>{ready === 1 ? "1 family" : `${ready} families`}</strong> ready of {rows.length} chosen.
            {[q.family ?? []].flat().length > MOST ? ` Only the first ${MOST} are listed: about 30–40 chats a day keeps the school's number safe.` : ""}
          </p>
          <DataTable label="Families to remind" columns={columns} rows={rows} rowKey={(r) => r.id} limit={rows.length} more={{ page: 1, href: () => "/fees/remind" }} />
        </>
      ) : (
        <EmptyState next={{ href: "/fees", label: "Choose families" }}>Tick families on the Fees list, then press Remind on WhatsApp.</EmptyState>
      )}
    </Screen>
  );
}
