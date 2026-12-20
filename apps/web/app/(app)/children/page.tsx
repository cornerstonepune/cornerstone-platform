import { NotYours } from "@/components/not-yours";
import { requireRight } from "@/lib/rights";
import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { DetailPanel } from "@/components/detail-panel";
import type { Stat } from "@/components/stat-tile";
import { ChildrenTable, ClassCountsLine, type Section } from "@/components/children/children-table";
import { PeekProvider, PeekSheet } from "@/components/children/peek";
import { EmptyState } from "@/components/empty-state";
import { FilterBar, type Filter } from "@/components/filter-bar";
import { DataTable } from "@/components/data-table";
import { GradeChip } from "@/components/grade-chip";
import { classGrades } from "@/lib/class-grades";
import type { Column } from "@/lib/ux-rules";
import { SwitchedOff } from "@/components/children/switched-off";
import { RollLine } from "@/components/roll-line";
import { schoolRoll } from "@/lib/roll";
import { requireStaff } from "@/lib/auth";
import { screensOn, childrenTable, latestNotes } from "@/lib/children-reads";
import { GROUPS, filterRows, groupRows, byRoll, needsAttention, peekParam, type Group } from "@/lib/children-view";

type Q = { q?: string; cls?: string; show?: string; group?: string; peek?: string };

// Children (UI-3b): the educator's own children in one table, or every class for the coordinator. The filters, the grouping and
// the page are all in the address, so a reload keeps them. Groups are computed on each visit and never stored.
export default async function Children({ searchParams }: { searchParams: Promise<Q> }) {
  const me = await requireStaff();
  if (!(await requireRight("children"))) return <NotYours what="Children" right />;
  if (!(await screensOn())) return <SwitchedOff title="Children" stage="Children" />;
  const sp = await searchParams;
  const t = await childrenTable({ ...me, email: me.email });
  // grouped by how they are doing unless the person chose another grouping, or "None": one table in Sr. No. order
  const several = t.classes.length > 1;
  // several classes: each class is its own section (a heading every class, ADR 0213 P6); one class: by how they are doing
  const fallback: Group = several && !t.classes.some((c) => c.id === sp.cls) ? "class" : "doing";
  const group = sp.group === "none" ? undefined : (GROUPS as readonly string[]).includes(sp.group ?? "") ? (sp.group as Group) : fallback;
  const f = { q: sp.q?.trim() || undefined, cls: t.classes.some((c) => c.id === sp.cls) ? sp.cls : undefined, show: sp.show === "attention" ? ("attention" as const) : undefined, group: group === "class" && !several ? undefined : group };
  const rows = filterRows(t.rows, f, t.today, t.days);
  const ordered = f.group ? groupRows(rows, f.group, t.today, t.days) : [{ key: "all", words: "All", rows: [...rows].sort(byRoll) }];
  // every row shows, in its group (ADR 0213: no pages); each group's heading carries its total
  const sections: Section[] = ordered.map((g) => ({ key: g.key, words: g.words, total: g.rows.length, rows: g.rows }));
  const href = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: f.q, cls: f.cls, show: f.show, group: sp.group, ...over })) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/children?${s}` : "/children";
  };
  const filters: Filter[] = [
    ...(several ? [{ name: "cls", label: "Class", value: f.cls, all: "All", options: t.classes.map((c) => [c.id, c.section] as const) }] : []),
    { name: "show", label: "Needs attention", value: f.show, all: "All", options: [["attention", "Needs attention"]] },
    // the grouping is in the address only when the person chose one: the default (how they are doing) is the first option, so Clear,
    // which keeps a required choice, lands on /children itself and not on /children?group=doing
    { name: "group", label: "Group by", value: sp.group === "none" ? "none" : f.group === fallback ? undefined : f.group, all: "", required: true, options: [...(several ? ([["class", "Class"]] as const) : []), ["doing", "How they are doing"], ["none", "None: one table in Sr. No. order"], ["attention", "Needs attention"]].sort((a, b) => Number(b[0] === fallback) - Number(a[0] === fallback)) as [string, string][] },
  ];
  const open = t.rows.find((r) => peekParam(r) === sp.peek);
  const initial = open ? { childId: open.childId, classId: open.classId, roll: open.roll, name: open.name, section: open.section, counts: open.counts } : null;
  const first = (f.cls ? t.classes.find((c) => c.id === f.cls) : t.classes[0])?.id;
  const everyone = me.role === "coordinator" || several;
  // a class's header counts show when one class is in view: chosen in the filter, or the person's only class
  const oneClass = f.cls ? t.classes.find((c) => c.id === f.cls) : t.classes.length === 1 ? t.classes[0] : undefined;
  const notes = await latestNotes({ ...me, email: me.email }, t.classes.filter((c) => me.classes?.includes(c.section)).map((c) => c.id));
  const attention = rows.filter((r) => needsAttention(r, t.today, t.days)).sort(byRoll);
  // the page's few numbers, plain counts (the filter, the sidebar and the card under the table are where they lead), a band under the title across the page (page charter A2: nothing chosen, no right column)
  // of the class in view when one is, else of every class shown, so the band never disagrees with the class line under it
  const sum = (k: "answers" | "reports") => (oneClass ? [oneClass] : t.classes).reduce((a, c) => a + (t.counts[c.id]?.[k] ?? 0), 0);
  const stats: Stat[] = [
    { n: rows.length, line: rows.length === 1 ? "child in view" : "children in view", id: "children" },
    { n: attention.length, line: "not seen for two weeks", tone: attention.length ? "act" : "ok", id: "attention", href: href({ show: "attention" }) },
    ...(notes ? [{ n: notes.toConfirm, line: notes.toConfirm === 1 ? "parent note to confirm" : "parent notes to confirm", tone: notes.toConfirm ? ("wait" as const) : ("ok" as const), id: "notes" }] : []),
    { n: sum("answers"), line: sum("answers") === 1 ? "answer to check" : "answers to check", tone: sum("answers") ? "wait" : "ok", id: "answers" },
    { n: sum("reports"), line: sum("reports") === 1 ? "parent report waiting" : "parent reports waiting", tone: sum("reports") ? "wait" : "ok", id: "reports" },
  ];
  // several classes and nothing narrowed: one row a class (live sweep, 10 Dec: every child of every class ran to 10 screens). A class
  // opens its children; a search or "Needs attention" still lists children across classes.
  const overview = several && !f.cls && !f.q && !f.show && sp.group === undefined;
  const grades = overview ? await classGrades(t.classes.map((c) => c.id)) : new Map<string, string>();
  const perClass = t.classes.map((c) => {
    const kids = t.rows.filter((r) => r.classId === c.id);
    return {
      id: c.id,
      section: c.section,
      n: kids.length,
      help: kids.filter((r) => r.helpOn).length,
      away: kids.filter((r) => needsAttention(r, t.today, t.days)).length,
      notes: kids.reduce((a, r) => a + (r.waiting ?? 0), 0),
      answers: t.counts[c.id]?.answers ?? 0,
      reports: t.counts[c.id]?.reports ?? 0,
    };
  });
  type PerClass = (typeof perClass)[number];
  const classCols: Column<PerClass>[] = [
    { key: "class", label: "Class", width: "11rem", keep: true, value: (c) => c.section, cell: (c) => <GradeChip grade={grades.get(c.id) ?? ""} label={c.section} href={href({ cls: c.id })} /> },
    { key: "n", label: "Children", num: true, width: "6.5rem", value: (c) => c.n },
    { key: "help", label: "Need help on a skill", num: true, width: "11rem", value: (c) => c.help, tone: (c) => (c.help ? "wait" : null) },
    { key: "away", label: "Not seen two weeks", num: true, width: "11rem", value: (c) => c.away, tone: (c) => (c.away ? "wait" : null) },
    { key: "notes", label: "Notes to confirm", num: true, width: "10rem", value: (c) => c.notes, tone: (c) => (c.notes ? "wait" : null) },
    { key: "answers", label: "Answers to check", num: true, width: "10rem", value: (c) => c.answers, tone: (c) => (c.answers ? "wait" : null) },
    { key: "reports", label: "Parent reports", num: true, width: "9rem", value: (c) => c.reports, tone: (c) => (c.reports ? "wait" : null) },
  ];
  const roll = everyone ? await schoolRoll() : null;
  return (
    <PeekProvider initial={initial}>
      <Screen
        stage={`${everyone ? "All classes" : "Your class"} · ${t.rows.length} ${t.rows.length === 1 ? "child" : "children"}`}
        title="Children"
        purpose="Every child, how they are doing, and who needs you next. Tick children to make one paper for them."
        action={first ? <Link href={`/children/${first}`} className="btn secondary">Class picture grid</Link> : <span />}
        next={null}
        panel={t.rows.length ? <DetailPanel summary={{ title: "Your children at a glance", stats }} /> : undefined}
      >
        {t.rows.length === 0 ? (
          <EmptyState>No class linked to you. The coordinator links you to the classes you teach.</EmptyState>
        ) : (
          <>
            {/* the whole school in view: say how its children sit in the roll, so 133 here and 144 on Families read as one whole (ADR 0271) */}
            {roll ? <RollLine roll={roll} /> : null}
            <FilterBar action="/children" filters={filters} search={{ name: "q", value: f.q, placeholder: "Name or Sr. No.", label: "Search by name or Sr. No." }} />
            {oneClass ? <ClassCountsLine section={oneClass.section} counts={t.counts[oneClass.id] ?? { answers: 0, reports: 0 }} reportsHref={`/children/reports?class=${encodeURIComponent(oneClass.section)}`} /> : null}
            {rows.length === 0 ? (
              <EmptyState>No child matches. Check the spelling, or <Link href="/children">Clear</Link> the filters.</EmptyState>
            ) : overview ? (
              <DataTable label="Classes" columns={classCols} rows={perClass} rowKey={(c) => c.id} limit={perClass.length} more={{ page: 1, href: () => "/children" }} tableClass="words" wide />
            ) : (
              <ChildrenTable sections={sections} grouped={Boolean(f.group)} searched={Boolean(f.q)} showClass={several && !f.cls} today={t.today} />
            )}
          </>
        )}
      </Screen>
      <PeekSheet />
    </PeekProvider>
  );
}
