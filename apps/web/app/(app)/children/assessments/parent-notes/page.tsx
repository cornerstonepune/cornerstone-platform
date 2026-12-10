import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EntityLink } from "@/components/entity-link";
import { FilterBar } from "@/components/filter-bar";
import { StatusChip, type State } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { deadline } from "@/lib/deadline";
import { assessmentHref } from "@/lib/assessment-ui";
import { assessmentList } from "@/lib/queries-papers";
import { childNames } from "@/lib/queries-children";
import { needRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { sql } from "@/lib/db";
import { assessmentKey, assessmentTitle } from "../assessment-key";

// Every parent note of an assessment in one list (ADR 0196): each is opened, read and signed on its child's report, one at a time,
// never in bulk. Nimish, 10 Dec: "where are these parent notes? I can't see any of them" — they sat one per child inside 31
// class reports. Only the assessments this person can open are read (`assessmentList` keeps to their classes).

const HERE = "/children/assessments/parent-notes";
type Row = { child_id: string; key: string; roll: string; section: string; written: string; signed: boolean; stale: boolean; name: string; title: string };
type Status = "sign" | "stale" | "signed";
const STATUS: Record<Status, { state: State; words: string }> = {
  sign: { state: "toConfirm", words: "To read and sign" },
  stale: { state: "late", words: "Out of date: rewrite" },
  signed: { state: "done", words: "Signed" },
};
const statusOf = (r: Row): Status => (r.signed ? "signed" : r.stale ? "stale" : "sign");

export default async function ParentNotesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await needRight("assessments");
  const me = await requireStaff();
  const q = await searchParams;
  const { rows: found } = await deadline(assessmentList({}, me));
  const titles = new Map(found.map((a) => [assessmentKey(a), assessmentTitle(a)]));
  const keys = [...titles.keys()];
  const notes = keys.length
    ? await deadline(sql<Omit<Row, "name" | "title">[]>`
        select n.child_id::text, n.assessment_key as key, c.roll_no as roll, c.section, to_char(n.created_at, 'YYYY-MM-DD') as written,
               n.approved_by is not null as signed,
               exists (select 1 from paper_assessment pa
                       join capture cp on cp.sheet_instance_id = pa.sheet_instance_id and cp.superseded_by is null
                       join item_result r on r.capture_id = cp.id and r.state = 'confirmed'
                       where pa.child_id = n.child_id and pa.assessment_key = n.assessment_key and r.confirmed_at > n.created_at) as stale
        from (select distinct on (child_id, assessment_key) * from parent_note
              where assessment_key = any(${keys}::text[]) order by child_id, assessment_key, created_at desc) n
        join child_now c on c.id = n.child_id`)
    : [];
  const names = await deadline(childNames([...new Set(notes.map((n) => n.child_id))], me.email));
  const all: Row[] = notes
    .map((n) => ({ ...n, name: names.get(n.child_id) ?? `Sr. No. ${n.roll}`, title: titles.get(n.key) ?? n.key }))
    .sort((a, b) => Number(a.signed) - Number(b.signed) || a.section.localeCompare(b.section) || a.title.localeCompare(b.title) || a.name.localeCompare(b.name));
  const shown = q.state && q.state in STATUS ? all.filter((r) => statusOf(r) === q.state) : all;
  const count = (s: Status) => all.filter((r) => statusOf(r) === s).length;
  const open = (r: Row) => `${assessmentHref(r.key)}/report/${encodeURIComponent(r.roll)}`;

  const columns: Column<Row>[] = [
    { key: "child", label: "Child", keep: true, value: (r) => r.name, cell: (r) => <EntityLink kind="child" id={r.child_id}>{r.name}</EntityLink> },
    { key: "class", label: "Class", width: "8rem", value: (r) => r.section },
    { key: "assessment", label: "Assessment", value: (r) => r.title, cell: (r) => <Link href={`${assessmentHref(r.key)}/report`}>{r.title}</Link> },
    { key: "written", label: "Written", width: "7rem", value: (r) => r.written },
    { key: "state", label: "State", status: true, keep: true, width: "12rem", value: (r) => statusOf(r), cell: (r) => <StatusChip state={STATUS[statusOf(r)].state} words={STATUS[statusOf(r)].words} compact /> },
    { key: "open", label: "", keep: true, width: "9rem", value: () => "open", cell: (r) => <Link href={open(r)} data-open-note>{r.signed ? "Read" : "Read and sign"}</Link> },
  ];

  return (
    <Screen
      stage="Teaching · Assessments"
      title="Parent notes"
      purpose="Every child's note on each assessment. Open one, read it whole and sign it; a parent sees only signed notes."
      next={{ href: "/children/assessments", label: "Assessments" }}
    >
      <div className="grid gap-[var(--space-3)]">
        <FilterBar
          action={HERE}
          filters={[]}
          segments={{
            name: "state",
            label: "State",
            all: { value: "", label: "All", count: all.length },
            options: [
              { value: "sign", label: "To sign", count: count("sign"), state: "wait" },
              { value: "stale", label: "Out of date", count: count("stale"), state: "act" },
              { value: "signed", label: "Signed", count: count("signed"), state: "ok" },
            ],
            value: q.state,
          }}
        />
        {shown.length ? (
          <DataTable label="Parent notes" columns={columns} rows={shown} rowKey={(r) => `${r.child_id}|${r.key}`} extras={{ attrs: (r) => ({ "data-note": `${r.child_id}|${r.key}` }) }} limit={shown.length} more={{ page: 1, href: () => HERE }} />
        ) : (
          <p className="text-body">{all.length ? "No note in this state." : "No parent note is written yet. Open an assessment's class report and write the missing notes."}</p>
        )}
      </div>
    </Screen>
  );
}
