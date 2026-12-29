import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { CueRow, Fact, Who } from "@/components/cue";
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
        <CueRow
          cue={p.kind === "event" ? "event" : "playbook"}
          title={
            <Link href={`/work/playbooks/${p.id}`} data-open-playbook={p.id}>
              {p.name}
            </Link>
          }
        >
          <Fact icon="checklist">{p.steps} {p.steps === 1 ? "step" : "steps"}</Fact>
          {p.docs ? <Fact icon="attached">{p.docs} {p.docs === 1 ? "document" : "documents"}</Fact> : null}
          {p.used ? <Fact icon="history">Used {p.used === 1 ? "once" : `${p.used} times`}, last {monthOf(p.last_used)}</Fact> : <Fact icon="history">Not used yet</Fact>}
        </CueRow>
      ),
    },
    { key: "keeper", label: "Keeper", width: "14rem", keep: true, value: (p) => p.keeper ?? "Nobody yet", cell: (p) => <Who id={p.keeper_id} name={p.keeper} /> },
  ];

  return (
    <Screen
      stage=""
      title="Playbooks"
      purpose=""
      action={make}
      tabs={<WorkTabs />}
    >
      <FilterBar
        action="/work/playbooks"
        unboxed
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
          <DataTable label="Playbooks" columns={cols} rows={rows} rowKey={(p) => p.id} limit={rows.length} tableClass="b-cuelist" wide />
        ) : (
          <EmptyState action={keeper && !all.length ? <PlaybookEditor staff={staff} /> : undefined}>
            {all.length ? "No playbook of this kind. Choose All." : keeper ? "No playbooks yet. Make the first one: Sports Day, the Learning Showcase, sending term reports." : "No playbooks yet. Whoever keeps them adds them here."}
          </EmptyState>
        )}
      </Section>
    </Screen>
  );
}
