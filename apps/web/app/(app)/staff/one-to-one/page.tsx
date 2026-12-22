import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import { NotYours } from "@/components/not-yours";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { ActionLink } from "@/components/ui/action";
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { DAY, mayHold, people, talks, type Person, type Talk } from "./data";

// 1:1s (ADR 0277; Nimish, 21 Dec 2026: "log 1v1s in the system ... the system itself becomes a complete repository of all 1v1 conversation ...
// what feedbacks we have given, what has been acted on"). A coordinator, head or founder sees each member of staff with their last 1:1 and
// the actions still open or late, and starts a new one; everyone sees the 1:1s they had, with what was agreed. Phone first.

export default async function OneToOnes({ searchParams }: { searchParams: Promise<{ with?: string }> }) {
  const me = await requireStaff();
  if (!(await requireRight("leave"))) return <NotYours what="1:1s" right />;
  const holds = await mayHold();
  const q = await searchParams;
  const only = holds && q.with && /^[0-9a-f-]{36}$/i.test(q.with) ? q.with : null;
  const [crew, list] = await Promise.all([holds ? people() : Promise.resolve([] as Person[]), talks(holds ? only : (me.id ?? null))]);

  const who: Column<Person>[] = [
    {
      key: "name",
      label: "Person",
      keep: true,
      value: (p) => p.name,
      cell: (p) => (
        <span className="grid">
          <EntityLink kind="staff" id={p.staff_id}>{p.name ?? "Unnamed"}</EntityLink>
          <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">{p.last_on ? `Last 1:1 · ${DAY(p.last_on)}` : "No 1:1 yet"}</span>
        </span>
      ),
    },
    { key: "talks", label: "1:1s", num: true, width: "4rem", value: (p) => p.talks, cell: (p) => (p.talks ? <Link href={`/staff/one-to-one?with=${p.staff_id}`} className="text-[var(--link)] underline">{p.talks}</Link> : "0") },
    {
      key: "open",
      label: "Actions",
      status: true,
      width: "9rem",
      keep: true,
      value: (p) => p.open,
      cell: (p) =>
        p.late ? <StatusChip state="overdue" words={`${p.late} late · ${p.open} open`} compact /> : p.open ? <StatusChip state="waiting" words={`${p.open} open`} compact /> : p.talks ? <StatusChip state="done" words="all done" compact /> : <span className="text-[var(--ink-muted)]">—</span>,
    },
    {
      key: "new",
      label: "",
      width: "8rem",
      keep: true,
      value: () => "New 1:1",
      cell: (p) => (
        <ActionLink kind="make" small href={`/staff/one-to-one/new?with=${p.staff_id}`} data-new-one-to-one={p.staff_id}>
          New 1:1
        </ActionLink>
      ),
    },
  ];

  const said: Column<Talk>[] = [
    { key: "on", label: "Date", width: "6rem", value: (t) => t.held_on, cell: (t) => <Link href={`/staff/one-to-one/${t.id}`} className="whitespace-nowrap font-semibold text-[var(--link)] underline" data-open-talk={t.id}>{DAY(t.held_on)}</Link> },
    ...(holds ? [{ key: "with", label: "With", width: "10rem", value: (t: Talk) => t.with_name, cell: (t: Talk) => <EntityLink kind="staff" id={t.with_staff}>{t.with_name ?? ""}</EntityLink> }] : []),
    { key: "by", label: "Held by", width: "10rem", value: (t) => t.held_name, cell: (t) => <EntityLink kind="staff" id={t.held_by}>{t.held_name ?? ""}</EntityLink> },
    { key: "summary", label: "Summary", line: true, value: (t) => t.summary, cell: (t) => <span className="line-clamp-2">{t.summary}</span> },
    { key: "open", label: "Open", num: true, width: "5rem", value: (t) => t.open, tone: (t) => (t.open ? "wait" : null), cell: (t) => `${t.open} of ${t.actions}` },
  ];

  return (
    <Screen
      stage="Staff"
      title="1:1s"
      purpose={holds ? "Your talks with each member of staff and what each of you agreed to do. Only the person, who held it, coordinators, heads and founders see them." : "Your 1:1s with your coordinator: what was said and what each of you agreed to do. Only you, who held it, coordinators, heads and founders see them."}
      next={null}
    >
      {holds && !only ? (
        <Section title="People" count={crew.length} why="Start a 1:1 from a person's line. It opens with what is still open from last time." label="People">
          <DataTable label="People and their 1:1s" columns={who} rows={crew} rowKey={(p) => p.staff_id} />
        </Section>
      ) : null}
      <Section
        title={only ? `1:1s with ${list[0]?.with_name ?? "this person"}` : holds ? "Every 1:1" : "Your 1:1s"}
        count={list.length}
        aside={only ? <Link href="/staff/one-to-one" className="text-[var(--link)] underline">Everyone</Link> : undefined}
        label="1:1s"
      >
        {list.length ? (
          <DataTable label="1:1s" columns={said} rows={list} rowKey={(t) => t.id} />
        ) : (
          <EmptyState>{holds ? "No 1:1 is written down yet. Start one from a person's line above." : "No 1:1 with you is written down yet. When your coordinator holds one, it shows here with what you agreed."}</EmptyState>
        )}
      </Section>
    </Screen>
  );
}
