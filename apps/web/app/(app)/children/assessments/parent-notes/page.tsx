import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { ActionLink } from "@/components/ui/action";
import { dateWords } from "@/lib/week";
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
import { grades } from "@/lib/queries";
import { assessmentKey, assessmentTitle } from "../assessment-key";

// Every parent note of an assessment in one list (ADR 0196): each is opened, read and signed on its child's report, one at a time,
// never in bulk. Nimish, 10 Dec: "where are these parent notes? I can't see any of them" — they sat one per child inside 31
// class reports. Only the assessments this person can open are read (`assessmentList` keeps to their classes).

const HERE = "/children/assessments/parent-notes";
type Row = { child_id: string; key: string; roll: string; section: string; band: string; written: string; signed: boolean; stale: boolean; name: string; title: string };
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
        select n.child_id::text, n.assessment_key as key, c.roll_no as roll, c.section, coalesce(class_band(c.tenant_id, c.section), c.band, '') as band, to_char(n.created_at, 'YYYY-MM-DD') as written,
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
  // The list grows by a class every paper (Nimish, 10 Dec: "put in proper filters, else the list will become too long"): tags with counts
  // for state and grade, a class and an assessment to choose, and a child's name to find. It opens on the person's own class, if they
  // have one with notes and nothing else is chosen; "Every class" shows all. Each tag counts the rows the other filters leave.
  const g = await deadline(grades());
  const classes = [...new Set(all.map((r) => r.section))].sort();
  const own = (me.classes ?? []).filter((c) => classes.includes(c));
  const bare = !Object.values(q).some((v) => v !== undefined);
  const cls = q.class || (bare && own.length === 1 ? own[0] : undefined);
  const grade = q.grade || undefined;
  const key = q.assessment || undefined;
  const find = q.q?.trim().toLowerCase() || undefined;
  const state = q.state && q.state in STATUS ? (q.state as Status) : undefined;
  const keep = (r: Row, skip?: "state" | "grade") =>
    (!cls || r.section === cls) && (!key || r.key === key) && (!find || r.name.toLowerCase().includes(find)) &&
    (skip === "grade" || !grade || r.band === grade) && (skip === "state" || !state || statusOf(r) === state);
  const shown = all.filter((r) => keep(r));
  const byState = all.filter((r) => keep(r, "state"));
  const byGrade = all.filter((r) => keep(r, "grade"));
  const count = (s: Status) => byState.filter((r) => statusOf(r) === s).length;
  const bands = [...new Set(all.map((r) => r.band))].sort((a, b) => g.ord(a) - g.ord(b));
  const papers = [...new Map(all.filter((r) => (!cls || r.section === cls) && (!grade || r.band === grade)).map((r) => [r.key, r.title])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1]));
  // a title says itself on one line; a long one is cut at a word, whole in its tip
  const short = (t: string) => (t.length > 40 ? `${t.slice(0, Math.max(t.lastIndexOf(" ", 38), 20))}…` : t);
  // ten notes a view, the rest a page on (P6: a page is at most two and a half screens)
  const page = Math.max(1, Math.trunc(Number(q.page)) || 1);
  const at = (p: number) => {
    const s = new URLSearchParams(Object.entries({ ...q, page: p > 1 ? String(p) : undefined }).filter((e): e is [string, string] => !!e[1])).toString();
    return `${HERE}${s ? `?${s}` : ""}`;
  };
  const open = (r: Row) => `${assessmentHref(r.key)}/report/${encodeURIComponent(r.roll)}`;

  const columns: Column<Row>[] = [
    { key: "child", label: "Child", keep: true, value: (r) => r.name, cell: (r) => <EntityLink kind="child" id={r.child_id}>{r.name}</EntityLink> },
    { key: "class", label: "Class", width: "8rem", value: (r) => r.section },
    { key: "assessment", label: "Assessment", value: (r) => r.title, cell: (r) => <span className="whitespace-nowrap" title={r.title}>{short(r.title)}</span> },
    { key: "written", label: "Written", width: "8rem", value: (r) => dateWords(r.written) },
    { key: "state", label: "State", status: true, keep: true, width: "12rem", value: (r) => statusOf(r), cell: (r) => <StatusChip state={STATUS[statusOf(r)].state} words={STATUS[statusOf(r)].words} compact /> },
    { key: "open", label: "", keep: true, width: "11rem", value: () => "open", cell: (r) => (r.signed ? <Link href={open(r)} data-open-note>Read</Link> : <ActionLink kind="sign" small href={open(r)} data-open-note>Read and sign</ActionLink>) },
  ];

  return (
    <Screen
      stage=""
      title="Parent notes"
      purpose="Every child's note on each assessment. Open one, read it whole and sign it; a parent sees only signed notes."
      next={{ href: "/children/assessments", label: "Assessments" }}
    >
      <div className="grid gap-[var(--space-3)]">
        <FilterBar
          action={HERE}
          wrap
          filters={[
            { name: "class", label: "Class", value: cls, all: "Every class", starting: !q.class && !!cls, options: classes.map((c) => [c, c] as const) },
            { name: "assessment", label: "Assessment", value: key, all: "Every assessment", options: (key && !papers.some(([k]) => k === key) ? [...papers, [key, titles.get(key) ?? key] as [string, string]] : papers).map(([k, t]) => [k, t] as const) },
          ]}
          search={{ name: "q", value: q.q?.trim() || undefined, placeholder: "Find a child" }}
          segments={[{
            name: "state",
            label: "State",
            all: { value: "", label: "All", count: byState.length },
            options: [
              { value: "sign", label: "To sign", count: count("sign"), state: "wait" },
              { value: "stale", label: "Out of date", count: count("stale"), state: "act" },
              { value: "signed", label: "Signed", count: count("signed"), state: "ok" },
            ],
            value: state,
          }, ...(bands.length > 1 ? [{
            name: "grade",
            label: "Grade",
            pick: true,
            all: { value: "", label: "Every grade", count: byGrade.length },
            options: bands.map((b) => ({ value: b, label: g.name(b) || "No grade", count: byGrade.filter((r) => r.band === b).length })),
            value: grade,
          }] : [])]}
        />
        {shown.length ? (
          <DataTable label="Parent notes" tableClass="one-by-one" columns={columns} rows={shown} rowKey={(r) => `${r.child_id}|${r.key}`} extras={{ attrs: (r) => ({ "data-note": `${r.child_id}|${r.key}` }) }} more={{ page, href: at }} />
        ) : (
          <p className="text-body">{all.length ? "No note fits these filters." : "No parent note is written yet. Open an assessment's class report and write the missing notes."}</p>
        )}
      </div>
    </Screen>
  );
}
