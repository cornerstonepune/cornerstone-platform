import Link from "@/components/link";
import { DataTable } from "@/components/data-table";
import type { Opened } from "@/components/detail-panel";
import type { Kind as PanelKind } from "@/components/kind-tile";
import { StatusChip } from "@/components/status-chip";
import { type Task } from "@/lib/todo";
import type { WaitRow } from "@/lib/today-waiting";
import type { Column } from "@/lib/ux-rules";
import { switchTopic } from "../topic-actions";

// The tasks behind one line of My day's list (ADR 0339): opened on the right as a table of its own, each task with its one action (a topic is marked taught in its
// row, for the class it names), ten to a page.
type Q = Record<string, string | undefined>;
const KEEP = ["tag", "class", "subject", "group", "kind"] as const;

/** My day's address with the filters kept and `change` applied (undefined removes a parameter). */
export function todayAt(q: Q, change: Q = {}): string {
  const p = new URLSearchParams();
  for (const k of [...KEEP, "day"]) if (q[k]) p.set(k, q[k]!);
  for (const [k, v] of Object.entries(change)) {
    if (v) p.set(k, v);
    else p.delete(k);
  }
  const s = p.toString();
  return s ? `/my-day?${s}` : "/my-day";
}

/** A task's one action: a link that opens that one item; a topic is marked taught in the row itself, for the class it names. */
function RowAction({ t }: { t: Task }) {
  if (t.kind !== "taught")
    return (
      <Link href={t.href} className="btn secondary whitespace-nowrap" data-action={t.kind} data-panel-task="">
        {t.action}
      </Link>
    );
  return (
    <form action={switchTopic} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="code" value={t.id.slice("taught:".length)} />
      <input type="hidden" name="taught" value="on" />
      {t.sections.length > 1 ? (
        <select name="class" aria-label={`Class taught ${t.topicName}`} className="select min-h-9 !w-auto">
          {t.sections.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      ) : (
        <input type="hidden" name="class" value={t.sections[0]} />
      )}
      <button className="btn secondary whitespace-nowrap" type="submit" data-action={t.kind} data-panel-mark="">
        {t.action}
      </button>
    </form>
  );
}

const columns = (mixed: boolean): Column<Task>[] => [
  { key: "priority", label: "Priority", status: true, width: "8rem", keep: true, value: (t) => t.state, cell: (t) => <StatusChip state={t.state} round={t.kind === "note" || t.kind === "record"} /> },
  ...(mixed ? [{ key: "what", label: "What", width: "11rem", value: (t: Task) => t.what }] : []),
  { key: "where", label: "Where", value: (t) => t.where },
  { key: "many", label: "How many", width: "7rem", value: (t) => t.many },
  { key: "action", label: "Action", width: "12rem", keep: true, value: (t) => t.action, cell: (t) => <RowAction t={t} /> },
];

const KIND: Record<string, PanelKind> = { "school-clash": "period", "school-draft": "period", "school-undone": "period", "school-late": "note", "school-materials": "activity", "group-record": "note", "group-notes": "note", "group-asks": "skill", "group-taught": "objective" };

/** A row opened on the right: the tasks behind it, each with its own action, ten to a page; or, for one of the school's counts, the count in
 *  words. "Open full page" is the page that does that kind of work. */
export function workPanel(r: WaitRow, o: { q: Q; tab?: string; page: number; closeHref: string }): Opened {
  const mixed = new Set(r.tasks.map((t) => t.kind)).size > 1;
  const body = r.tasks.length ? (
    <div className="min-w-0" data-part="waiting-rows">
      <DataTable
        label={r.what}
        columns={columns(mixed)}
        rows={r.tasks}
        rowKey={(t) => t.id}
        extras={{ attrs: (t) => ({ "data-kind": t.kind, "data-state": t.state, "data-shows": t.shows }) }}
        more={{ page: o.page, href: (n: number) => todayAt(o.q, { open: `wait:${r.key}`, page: n > 1 ? String(n) : undefined }) }}
      />
    </div>
  ) : (
    <p>
      {r.many}: {r.what.toLowerCase()}.
    </p>
  );
  return { key: `wait:${r.key}`, kind: KIND[r.key] ?? "assessment", title: r.what, line: r.many, closeHref: o.closeHref, full: r.home ?? undefined, tab: o.tab, tabs: [{ key: "waiting", label: "What waits", body }] };
}
