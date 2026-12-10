import { Card } from "@/components/cards";
import { Screen } from "@/components/app-frame";
import Link from "@/components/link";
import { DataTable } from "@/components/data-table";
import { FilterBar } from "@/components/filter-bar";
import type { Column } from "@/lib/ux-rules";
import { requireStaff } from "@/lib/auth";
import { EngineDown } from "@/lib/engine";
import { schoolZone } from "@/lib/school-clock";
import { type Edit, type Rules, rulesOf } from "@/lib/timetable-rules";
import { AddRule, EditRow, type Kind } from "./forms";
import { lastChanges, rowsOf, said, when, type Row } from "./rows";
import "../timetable.css";
import { TtEmpty } from "../tt-error";
import { needRight } from "@/lib/rights";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

const KINDS: { value: Kind; label: string; heading: string; empty: string }[] = [
  {
    value: "period",
    label: "Period times",
    heading: "Period times",
    empty: "No period times yet.",
  },
  {
    value: "fixed",
    label: "Fixed slots",
    heading: "Fixed slots",
    empty: "Nothing is fixed. Pin a slot to keep a period for one thing, on chosen days.",
  },
  {
    value: "block",
    label: "Blocked days",
    heading: "Blocked days",
    empty: "Nothing is blocked. Block a day when school is off, or a period that must stay free.",
  },
  {
    value: "limit",
    label: "Subject limits",
    heading: "Subject limits",
    empty: "No limits yet. Set the most periods of a subject, the fewest, or both.",
  },
  {
    value: "history",
    label: "History of edits",
    heading: "History of edits",
    empty: "No rule has been changed yet.",
  },
];
// the newest edits first; the rest one tap away, so the page stays short (P6)
const HISTORY_CAP = 10;

export default async function RulesPage({ searchParams }: Props) {
  await needRight("timetable");
  const me = await requireStaff();
  const q = await searchParams;
  const zone = await schoolZone();
  // one table per view (ADR 0213 P6): the kinds are tags with their counts over it
  const kind: Kind = q.kind === "fixed" || q.kind === "block" || q.kind === "limit" || q.kind === "history" ? q.kind : "period";
  let rules: Rules | null = null;
  let down: string | null = null;
  try {
    rules = await rulesOf(me.email, q.class || undefined);
  } catch (e) {
    if (!(e instanceof EngineDown)) throw e;
    down = e.message;
  }
  const grouped = rules ? rowsOf(rules, lastChanges(rules, zone)) : null;
  const total = rules ? rules.periods.length + rules.fixed.length + rules.blocks.length + rules.limits.length : 0;
  const here = (extra: Record<string, string | undefined> = {}) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({
      class: rules?.class.id,
      kind,
      ...extra,
    }))
      if (v) p.set(k, v);
    return `/timetable/rules?${p}`;
  };
  const view = KINDS.find((k) => k.value === kind)!;
  const count = (k: Kind) => (!rules || !grouped ? 0 : k === "history" ? rules.history.length : grouped[k].length);
  const history = rules ? (q.all ? rules.history : rules.history.slice(0, HISTORY_CAP)) : [];
  return (
    <Screen
      stage={rules ? `${rules.class.grade} ${rules.class.section} · ${total} rules` : "Timetable"}
      title="Timetable rules"
      purpose="Period times, blocked days, fixed slots and subject limits, kept as rows with who changed them."
      action={
        <a href={kind === "history" || kind === "period" ? `${here({ kind: "block" })}#new-rule` : "#new-rule"} className="btn" data-ux="action">
          Add a rule
        </a>
      }
      next={{
        href: "/timetable?view=fortnight&tab=draft&show=draft",
        label: "Draft from the rules",
      }}
    >
      <Card className="tt">
        {down ? (
          <p className="tt-chip late" role="alert">
            {down}
          </p>
        ) : null}
        {q.error ? (
          <p className="tt-chip late" role="alert">
            {q.error}
          </p>
        ) : null}
        {q.saved ? (
          <p className="tt-chip done" role="status">
            Saved.
          </p>
        ) : null}
        {rules === null || grouped === null ? (
          !down && <TtEmpty>No class has a timetable yet. Rules appear here once the school&apos;s timetable is loaded.</TtEmpty>
        ) : (
          <>
            <FilterBar
              action="/timetable/rules"
              segments={{
                name: "kind",
                label: "Kind of rule",
                value: kind,
                options: KINDS.map((k) => ({
                  value: k.value,
                  label: k.label,
                  count: count(k.value),
                })),
              }}
              filters={[
                {
                  name: "class",
                  label: "Class",
                  value: rules.class.id,
                  required: true,
                  all: "",
                  options: rules.classes.map((c) => [c.id, `${c.grade} ${c.section}`] as const),
                },
              ]}
            />
            <section className="tt-block" aria-labelledby={`h-${kind}`} data-rules={kind}>
              <h2 id={`h-${kind}`} className="sr-only">
                {view.heading}
              </h2>
              {count(kind) === 0 ? (
                <TtEmpty>{view.empty}</TtEmpty>
              ) : kind === "history" ? (
                <DataTable
                  label={view.heading}
                  wide
                  columns={
                    [
                      {
                        key: "when",
                        label: "When",
                        width: "10rem",
                        value: (e: Edit) => when(e.at, zone),
                        cell: (e: Edit) => <span className="tt-note">{when(e.at, zone)}</span>,
                      },
                      {
                        key: "what",
                        label: "Change",
                        value: (e: Edit) => said(e),
                      },
                    ] satisfies Column<Edit>[]
                  }
                  rows={history}
                  rowKey={(e) => e.id}
                  limit={history.length}
                  extras={{ attrs: () => ({ "data-edit": "" }) }}
                />
              ) : (
                <DataTable
                  label={view.heading}
                  wide
                  columns={
                    [
                      { key: "rule", label: "Rule", value: (r: Row) => r.name },
                      {
                        key: "value",
                        label: "Value",
                        width: "16rem",
                        value: (r: Row) => r.value,
                      },
                      {
                        key: "by",
                        label: "Changed by, when",
                        width: "15rem",
                        value: (r: Row) => r.by,
                      },
                      {
                        key: "edit",
                        label: "Edit",
                        value: () => "Edit",
                        width: "6rem",
                        cell: (r: Row) => (
                          <Link href={`${here({ edit: r.id })}#row-${r.id}`} className="btn secondary">
                            Edit
                          </Link>
                        ),
                      },
                    ] satisfies Column<Row>[]
                  }
                  rows={grouped[kind]}
                  rowKey={(r) => r.id}
                  limit={grouped[kind].length}
                  extras={{
                    attrs: (r) => ({ id: `row-${r.id}`, "data-rule": r.rule }),
                    expand: (r) => (q.edit === r.id ? <EditRow row={r} rules={rules!} back={here()} /> : null),
                  }}
                />
              )}
              {kind === "history" && !q.all && rules.history.length > HISTORY_CAP ? (
                <Link href={here({ all: "1" })} className="btn secondary self-start">
                  Show all {rules.history.length}
                </Link>
              ) : null}
            </section>
            {kind === "history" ? null : (
              <p className="tt-note">Edit opens the row&rsquo;s fields with Save and Cancel; Save keeps who changed it and when, under History of edits.</p>
            )}
            <AddRule rules={rules} kind={kind} />
          </>
        )}
      </Card>
    </Screen>
  );
}
