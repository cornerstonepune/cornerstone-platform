import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { CueRow, DayTile, Face, Fact, Who, WorkBar } from "@/components/cue";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import { NotYours } from "@/components/not-yours";
import { Section } from "@/components/section";
import { SectionTabs } from "@/components/section-tabs";
import { StatusChip } from "@/components/status-chip";
import { ActionLink } from "@/components/ui/action";
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { DAY, mayHold, people, talks, type Person, type Talk } from "./data";

// 1:1s (ADR 0277; Nimish, 21 Dec 2026: "log 1v1s in the system ... the system itself becomes a complete repository of all 1v1 conversation ...
// what feedbacks we have given, what has been acted on"). A coordinator, head or founder sees each member of staff with their last 1:1 and
// the actions still open or late, and starts a new one; everyone sees the 1:1s they had, with what was agreed. Phone first.

export default async function OneToOnes({ searchParams }: { searchParams: Promise<{ with?: string; tab?: string }> }) {
  const me = await requireStaff();
  if (!(await requireRight("leave"))) return <NotYours what="1:1s" right />;
  const holds = await mayHold();
  const q = await searchParams;
  const only = holds && q.with && /^[0-9a-f-]{36}$/i.test(q.with) ? q.with : null;
  const [crew, list] = await Promise.all([holds ? people() : Promise.resolve([] as Person[]), talks(holds ? only : (me.id ?? null))]);

  const tab = holds && !only && q.tab !== "all" ? "people" : "all";
  // who needs one first: something late, something open, then nobody has sat with them yet
  const rank = (p: Person) => (p.late ? 0 : p.open ? 1 : p.talks ? 3 : 2);
  const sorted = [...crew].sort((a, b) => rank(a) - rank(b) || (a.last_on ?? "").localeCompare(b.last_on ?? "") || (a.name ?? "").localeCompare(b.name ?? ""));

  const who: Column<Person>[] = [
    {
      key: "name",
      label: "Who",
      keep: true,
      value: (p) => p.name,
      cell: (p) => (
        <CueRow lead={<Face name={p.name} />} title={<EntityLink kind="staff" id={p.staff_id}>{p.name ?? "Unnamed"}</EntityLink>}>
          {p.last_on ? (
            <Fact icon="week">
              <Link href={`/staff/one-to-one?with=${p.staff_id}`}>
                {DAY(p.last_on)} · {p.talks} {p.talks === 1 ? "talk" : "talks"}
              </Link>
            </Fact>
          ) : null}
        </CueRow>
      ),
    },
    {
      key: "open",
      label: "Agreed",
      status: true,
      width: "12rem",
      keep: true,
      value: (p) => p.open,
      cell: (p) => (
        <>
          {p.late ? <StatusChip state="overdue" words={`${p.late} late`} compact /> : null}
          {p.open - p.late > 0 ? <StatusChip state="waiting" words={`${p.open - p.late} open`} compact /> : null}
          {p.talks ? null : <StatusChip state="blank" words="Not yet" compact />}
          {p.talks && !p.open ? <StatusChip state="done" words="All done" compact /> : null}
        </>
      ),
    },
  ];

  const said: Column<Talk>[] = [
    {
      key: "on",
      label: holds ? "With" : "1:1",
      keep: true,
      value: (t) => t.held_on,
      cell: (t) => (
        <CueRow lead={<DayTile date={t.held_on} />} title={<Link href={`/staff/one-to-one/${t.id}`} data-open-talk={t.id}>{holds ? t.with_name : `With ${t.held_name ?? "your coordinator"}`}</Link>}>
          <span className="line-clamp-2">{t.summary}</span>
        </CueRow>
      ),
    },
    { key: "open", label: "Agreed", status: true, keep: true, width: "12rem", value: (t) => t.open, cell: (t) => (t.actions ? <WorkBar done={t.actions - t.open} late={0} of={t.actions} /> : null) },
    ...(holds ? [{ key: "by", label: "Held by", width: "14rem", value: (t: Talk) => t.held_name, cell: (t: Talk) => <Who id={t.held_by} name={t.held_name} /> }] : []),
  ];

  return (
    <Screen stage="" title="1:1s" purpose={holds ? "Everyone but you. Seen only by the person, who held it, coordinators, heads and founders." : "Only you, who held it, coordinators, heads and founders see these."} next={null}>
      {holds && !only ? (
        <SectionTabs
          part="one-to-one"
          label="1:1s"
          current={tab === "all" ? "/staff/one-to-one?tab=all" : "/staff/one-to-one"}
          tabs={[
            { href: "/staff/one-to-one", label: "People", icon: "class", count: crew.length },
            { href: "/staff/one-to-one?tab=all", label: "All 1:1s", icon: "one-to-one", count: list.length },
          ]}
        />
      ) : null}
      {tab === "people" ? (
        <DataTable
          label="People and their 1:1s"
          columns={who}
          rows={sorted}
          rowKey={(p) => p.staff_id}
          tableClass="b-cuelist"
          actionsWidth="8rem"
          actions={(p) => (
            <ActionLink kind="make" icon="record" small href={`/staff/one-to-one/new?with=${p.staff_id}`} data-new-one-to-one={p.staff_id}>
              Start
            </ActionLink>
          )}
          wide
        />
      ) : (
        <Section
          title={only ? `1:1s with ${list[0]?.with_name ?? "this person"}` : holds ? "Every 1:1" : "Your 1:1s"}
          count={list.length}
          aside={only ? <Link href="/staff/one-to-one">Everyone</Link> : undefined}
          label="1:1s"
        >
          {list.length ? (
            <DataTable label="1:1s" columns={said} rows={list} rowKey={(t) => t.id} tableClass="b-cuelist" wide />
          ) : (
            <EmptyState>{holds ? "No 1:1 yet. Start one from People." : "No 1:1 yet. Yours will show here with what you agreed."}</EmptyState>
          )}
        </Section>
      )}
    </Screen>
  );
}
