import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import { FilterBar } from "@/components/filter-bar";
import Link from "@/components/link";
import { Section } from "@/components/section";
import { requireStaff } from "@/lib/auth";
import { needRight, requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { playbooks, type PlaybookLine } from "@/lib/work";
import { keeperChoices, monthOf, rolesOfSchool } from "./data";
import { DraftFromFiles } from "./draft-dialog";
import { PlaybookEditor } from "./editors";
import { WorkTabs } from "../work-tabs";

// Work › Playbooks (ADR 0260): how the school does things, kept: the steps of a recurring job, who does each and when, what to send. All staff
// read; whoever keeps playbooks (right `playbooks`) makes and changes them. Events / Jobs tags with counts filter the one table.
export default async function PlaybooksPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  await requireStaff();
  await needRight("work");
  const asked = await searchParams;
  const [all, keeper, staff, roles] = await Promise.all([playbooks(), requireRight("playbooks"), keeperChoices(), rolesOfSchool()]);
  const kind = asked.kind === "event" || asked.kind === "job" ? asked.kind : "";
  const rows = all.filter((p) => !kind || p.kind === kind);
  const make = keeper ? (
    <>
      <DraftFromFiles roles={roles} />
      <PlaybookEditor staff={staff} primary />
    </>
  ) : undefined;

  const cols: Column<PlaybookLine>[] = [
    {
      key: "name",
      label: "Playbook",
      keep: true,
      value: (p) => p.name,
      cell: (p) => (
        <span className="grid gap-[var(--space-1)]">
          <Link href={`/work/playbooks/${p.id}`} className="font-semibold" data-open-playbook={p.id}>
            {p.name}
          </Link>
          {p.purpose ? <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">{p.purpose}</span> : null}
        </span>
      ),
    },
    { key: "kind", label: "Kind", width: "7rem", value: (p) => (p.kind === "event" ? "Event" : "Job") },
    { key: "keeper", label: "Keeper", width: "11rem", value: (p) => p.keeper, cell: (p) => (p.keeper ? <EntityLink kind="staff" id={p.keeper_id}>{p.keeper}</EntityLink> : null) },
    { key: "steps", label: "Steps", width: "6rem", num: true, value: (p) => p.steps },
    { key: "docs", label: "Documents", width: "7rem", num: true, value: (p) => p.docs },
    { key: "used", label: "Times used", width: "7rem", num: true, value: (p) => p.used },
    { key: "last", label: "Last used", width: "8rem", value: (p) => monthOf(p.last_used), cell: (p) => <span className="whitespace-nowrap">{monthOf(p.last_used)}</span> },
  ];

  return (
    <Screen
      stage="Work"
      title="Playbooks"
      purpose="How we do things here: steps, who and when, what to send. An event made from a playbook gives each task its instructions."
      action={make}
    >
      <WorkTabs />
      <FilterBar
        action="/work/playbooks"
        filters={[]}
        segments={{
          name: "kind",
          label: "Kind",
          all: { value: "", label: "All", count: all.length },
          options: [
            { value: "event", label: "Events", count: all.filter((p) => p.kind === "event").length },
            { value: "job", label: "Jobs", count: all.filter((p) => p.kind === "job").length },
          ],
          value: kind,
        }}
      />
      <Section title="Playbooks" count={rows.length} label="Playbooks">
        {rows.length ? (
          <DataTable label="Playbooks" columns={cols} rows={rows} rowKey={(p) => p.id} limit={rows.length} wide />
        ) : (
          <EmptyState action={keeper && !all.length ? <PlaybookEditor staff={staff} /> : undefined}>
            {all.length ? "No playbook of this kind. Choose All." : keeper ? "No playbooks yet. Make the first one: Sports Day, the Learning Showcase, sending term reports." : "No playbooks yet. Whoever keeps them adds them here."}
          </EmptyState>
        )}
      </Section>
    </Screen>
  );
}
