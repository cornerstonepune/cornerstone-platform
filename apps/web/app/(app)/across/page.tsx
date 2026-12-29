import Link from "@/components/link";
import { ActionLink } from "@/components/ui/action";
import { DataTable } from "@/components/data-table";
import { DetailPanel, parseOpen } from "@/components/detail-panel";
import { EmptyState } from "@/components/empty-state";
import { Screen } from "@/components/app-frame";
import { byClass, classKey, type ClassAcross } from "@/lib/across-classes";
import { requireStaff } from "@/lib/auth";
import { deadline } from "@/lib/deadline";
import { sql } from "@/lib/db";
import { classWords } from "@/lib/needs-you";
import { grades } from "@/lib/queries";
import { across } from "@/lib/queries-across";
import { classPanel, StageChips } from "./class-panel";
import { needRight } from "@/lib/rights";

// Across every class (page charter Part C: "keep its job (Nimish locked it 22 Oct)"; ADR 0213 batch B2: one table, a class a row, what
// to follow up its own column). Its job is the scope Nimish locked on 2026-10-22: "each class and subject's stage, overdue checks, papers missing over 3 days,
// children struggling in two or more subjects". One table, a class to a row; a class opens on
// the right (`?open=class:<id>&tab=…`) with the rows behind each number; with nothing chosen the right side is the school's four totals.
// Every member of staff opens it (goals/ux9c-one-role.yaml); every class is on it, whatever is chosen elsewhere.
/** A count that opens what it counts; nothing to open, nothing to press. */
const Count = ({ n, href, cell }: { n: number; href: string; cell: string }) => (n ? <Link href={href} data-cell={cell}>{n}</Link> : <span data-cell={cell}>0</span>);

export default async function AcrossPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await needRight("children");
  const me = await requireStaff();
  const { open, tab } = await searchParams;
  const [a, g, classes] = await deadline(Promise.all([across(me.email, me), grades(), sql<{ id: string; label: string }[]>`select distinct on (label) id::text, label from school_class order by label, created_at`]));
  const ids: Record<string, string> = Object.fromEntries(classes.map((c) => [c.label, c.id]));
  const rows = byClass(a);
  const name = (c: ClassAcross) => classWords(g, c.band, c.section);
  const key = (c: ClassAcross) => classKey(c.section, ids);
  const href = (c: ClassAcross, t?: string) => `/across?open=class:${key(c)}${t ? `&tab=${t}` : ""}`;
  const chosen = parseOpen(open);
  const row = chosen?.kind === "class" ? rows.find((c) => key(c) === chosen.id) : undefined;
  const panel = row
    ? classPanel(row, { key: `class:${key(row)}`, name: name(row), full: ids[row.section] ? `/children/${ids[row.section]}` : null, hours: a.hours, days: a.days, subjects: a.subjects, tab })
    : null;
  const overduePapers = a.overdue.reduce((n, o) => n + o.papers, 0);
  const summary = {
    title: "Every class",
    stats: [
      { id: "overdue", n: overduePapers, line: `papers with answers waiting over ${a.hours} hours`, tone: overduePapers ? ("act" as const) : undefined },
      { id: "missing", n: a.missing.length, line: `papers not back over ${a.days} days`, tone: a.missing.length ? ("wait" as const) : undefined },
      { id: "struggling", n: a.struggling.length, line: "children needing help in two or more subjects", tone: a.struggling.length ? ("act" as const) : undefined },
    ],
    after:
      a.subjects < 2 ? (
        <p className="b-label b-muted">{`Only ${a.subjects === 1 ? "one subject has" : "no subject has"} children's results so far, so no child can need help in two.`}</p>
      ) : null,
  };
  return (
    <Screen
      stage="School · across every class"
      title="Across every class"
      purpose="Where each class's assessments stand: answers waiting too long, papers not back, children needing help in two subjects."
      action={
        <ActionLink kind="check" primary href="/children/assessments?status=check">
          Check answers
        </ActionLink>
      }
      panel={<DetailPanel open={panel} summary={summary} />}
    >
      <section className="mt-[var(--space-4)] grid min-w-0 gap-[var(--space-2)]" aria-labelledby="classes-h">
        <h2 id="classes-h" className="text-[length:var(--text-title-small)] font-semibold">Each class</h2>
        {rows.length ? (
          <DataTable
            label="Each class"
            rows={rows}
            rowKey={(c) => c.section}
            extras={{ attrs: (c) => ({ "data-class": c.section, "data-open-key": `class:${key(c)}` }) }}
            // number columns as wide as their headers, which never wrap (live, 10 Dec: the last two headers ran past the screen); Stage's
            // chips are drawn by a part, so it says its own least
            columns={[
              {
                key: "class",
                label: "Class",
                keep: true,
                value: (c) => name(c),
                cell: (c) => (
                  <Link href={href(c)} scroll={false} data-class-open aria-expanded={row?.section === c.section} className={row?.section === c.section ? "font-semibold" : undefined}>
                    {name(c)}
                  </Link>
                ),
              },
              {
                key: "stage",
                label: "Stage",
                width: "15rem",
                keep: true,
                value: (c) => c.stages.length,
                cell: (c) =>
                  c.stages.length ? (
                    // a subject and its chips on one line, so a class row stays one row high (live sweep, 10 Dec: 54 px rows)
                    <ul className="grid gap-1">
                      {c.stages.map((s) => (
                        <li key={s.subject} data-stage={s.subject} className="flex flex-wrap items-center gap-x-[var(--space-1)]">
                          <span className="b-label">{s.subject}</span> <StageChips s={s} />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="b-muted">No assessment yet</span>
                  ),
              },
              { key: "follow", label: "To follow up", num: true, keep: true, width: "7.5rem", lead: true, tone: (c) => (c.follow ? c.tone ?? null : null) as "act" | "wait" | "ok" | null, value: (c) => c.follow },
              { key: "overdue", label: "Overdue checks", num: true, keep: true, width: "9rem", value: (c) => c.overdue?.papers ?? 0, cell: (c) => <Count n={c.overdue?.papers ?? 0} href={href(c, "overdue")} cell="overdue" /> },
              { key: "missing", label: `Papers not back, over ${a.days} days`, num: true, keep: true, width: "12rem", value: (c) => c.missing.length, cell: (c) => <Count n={c.missing.length} href={href(c, "missing")} cell="missing" /> },
              // with one subject's results no child can need help in two: the column could never fill
              ...(a.subjects < 2 ? [] : [{ key: "help", label: "Needing help in two subjects", num: true, keep: true, line: true, width: "13rem", value: (c: ClassAcross) => c.struggling.length, cell: (c: ClassAcross) => <Count n={c.struggling.length} href={href(c, "help")} cell="help" /> }]),
            ]}
          />
        ) : (
          <EmptyState>No class has an assessment, a paper out or a child&apos;s result yet.</EmptyState>
        )}
      </section>
    </Screen>
  );
}
