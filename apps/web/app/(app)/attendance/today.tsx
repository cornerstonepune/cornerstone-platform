// The Today tab of /attendance (ADR 0190; it was the page /children/register, SO-register, ADR 0166, design/wireframes/SO-register.html): the morning register, one page that reads by
// who opens it. An educator (phone): one of the classes they teach today, each child Here / Away / Late, a child whose parent
// sent an absence notice for today starting on Away with the parent's words. The office (laptop): a day, the children away
// that no parent has told us of with a WhatsApp link (the site sends nothing), and the classes; a class opens to change
// its marks, past days included. Built only from the kit (docs/frontend/DESIGN.md §0).
import type { ReactNode } from "react";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import Link from "@/components/link";
import { EntityLink } from "@/components/entity-link";
import { ChildLink, ClassLink } from "./entity";
import { Notice } from "@/components/parts";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { ActionLink } from "@/components/ui/action";
import { myDesk } from "@/lib/desk";
import { namesMayShow } from "@/lib/queries-coordinator";
import { schoolToday, schoolZone } from "@/lib/school-clock";
import type { Column } from "@/lib/ux-rules";
import { saveRegister } from "./actions";
import { showOnly } from "./children-tab";
import { firstParents, gateCounts, realDate, registerDay, type ClassDay, type Silent } from "./data";
import { Marks } from "./marks";

type Q = Record<string, string | undefined>;
const HERE = "/attendance";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_YOURS = "This class is not yours: nothing is shown.";
const REFUSED: Record<string, string> = {
  class: NOT_YOURS,
  past: "Only the office changes the register of a past day.",
  ahead: "A register is taken on the day, never ahead of it.",
  none: "There was no child to mark: nothing was saved.",
  db: "The register was not saved. Nothing was changed; try again.",
};
const count = (d: ClassDay, m: string) => d.kids.filter((k) => k.mark === m).length;
const taken = (d: ClassDay) => d.kids.some((k) => k.mark);

export async function Today({ me, q }: { me: { email: string }; q: Q }) {
  const [office, desk, today, zone] = await Promise.all([namesMayShow(), myDesk(), schoolToday(), schoolZone()]);
  const outcome: ReactNode = q.done === "saved" ? (
    <Notice tone="neem">{`Register saved: ${Number(q.here) || 0} here, ${Number(q.away) || 0} away${Number(q.late) ? `, ${Number(q.late)} late` : ""}.`}</Notice>
  ) : q.refused && REFUSED[q.refused] ? (
    <Notice tone="terracotta" alert>{REFUSED[q.refused]}</Notice>
  ) : null;
  const wanted = UUID.test(q.class ?? "") ? q.class! : null;
  let body: ReactNode;
  if (office) {
    const on = realDate(q.on ?? "") && q.on! <= today ? q.on! : today;
    const [days, gate] = await Promise.all([registerDay(on, null, wanted ? new Set([wanted]) : null, me.email, zone), gateCounts(on, null)]);
    body = await officeView(days, gate, on, wanted, today, q);
  } else if (!desk.classes.length) {
    body = <EmptyState>You teach no class today, so there is no register for you to take.</EmptyState>;
  } else if (wanted && !desk.classes.some((c) => c.id === wanted)) {
    body = <Notice tone="terracotta" alert>{NOT_YOURS}</Notice>;
  } else {
    const pick = wanted ?? desk.classes[0].id;
    const [day] = await registerDay(today, [pick], new Set([pick]), me.email, zone);
    const name = desk.classes.find((c) => c.id === pick)!.name;
    body = (
      <>
        {desk.classes.length > 1 ? (
          <FilterBar
            action={HERE}
            filters={[]}
            segments={{
              name: "class",
              label: "Your classes",
              value: pick === desk.classes[0].id ? "" : pick,
              all: { value: "", label: desk.classes[0].name },
              options: desk.classes.slice(1).map((c) => ({ value: c.id, label: c.name })),
            }}
          />
        ) : null}
        {day ? <><p><strong>{day.takenAt ? <>{name}: register taken at {day.takenAt} by <EntityLink kind="staff" id={day.takenById}>{day.takenBy}</EntityLink>.</> : `${name}: register not taken yet.`}</strong></p>{marks(day, pick, today)}</> : <EmptyState>{name} has no child on its roll today.</EmptyState>}
      </>
    );
  }
  return (
    <>
      {outcome}
      {body}
    </>
  );
}

/** One class's choices: each child's mark, else Away when a parent told us, else Here. */
function marks(day: ClassDay, classId: string, on: string) {
  const rows = day.kids.map((k) => ({ id: k.id, name: k.name, start: k.mark ?? (k.told ? ("away" as const) : ("here" as const)), words: k.told ? k.words : null }));
  return <Marks key={`${classId}${on}${day.takenAt}`} rows={rows} action={saveRegister} classId={classId} on={on} />;
}

async function officeView(days: ClassDay[], gate: Map<string, { in: number; absent: number }>, on: string, open: string | null, today: string, q: Q) {
  const all = days.flatMap((d) => d.kids);
  const silentKids = all.filter((k) => k.mark === "away" && !k.told);
  const parents = await firstParents(silentKids.map((k) => k.id));
  const classOf = new Map(days.map((d) => [d.id, d]));
  const silent: Silent[] = silentKids.map((k) => ({ kid: k, className: classOf.get(k.classId)!.name, by: k.by ?? "", parent: parents.get(k.id)?.first ?? null, phone: parents.get(k.id)?.phone ?? null }));
  const at = (to: Q) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ on: on === today ? undefined : on, class: q.class, ...to })) if (v) p.set(k, v);
    return p.size ? `${HERE}?${p}` : HERE;
  };
  const stats = [
    { id: "taken", n: days.filter(taken).length, line: `classes taken, of ${days.length}`, tone: days.every(taken) ? ("ok" as const) : ("wait" as const) },
    { id: "here", n: all.filter((k) => k.mark === "here").length, line: "here" },
    { id: "away", n: all.filter((k) => k.mark === "away").length, line: "away" },
    { id: "gate", n: days.reduce((n, d) => n + (gate.get(d.id)?.in ?? 0), 0), line: "in at the gate, from the file" },
    { id: "not-told", n: silent.length, line: "away, and not told", tone: silent.length ? ("wait" as const) : undefined },
  ];
  const silentCols: Column<Silent>[] = [
    { key: "child", label: "Child", keep: true, width: "13rem", value: (r) => r.kid.name, cell: (r) => <ChildLink id={r.kid.id} name={r.kid.name} /> },
    { key: "class", label: "Class", keep: true, width: "10rem", value: (r) => r.className, cell: (r) => <ClassLink id={r.kid.classId} name={r.className} /> },
    { key: "by", label: "Marked by", width: "12rem", value: (r) => r.by, cell: (r) => <EntityLink kind="staff" id={r.kid.byId}>{r.by}</EntityLink> },
    {
      key: "wa",
      label: "Parent",
      width: "14rem",
      value: (r) => r.parent,
      cell: (r) => {
        return r.phone ? <a href={`https://wa.me/${r.phone}`} target="_blank" rel="noreferrer">WhatsApp {r.parent}</a> : "No phone on file";
      },
    },
  ];
  const classCols: Column<ClassDay>[] = [
    { key: "class", label: "Class", keep: true, width: "12rem", value: (d) => d.name, cell: (d) => <Link href={at({ class: d.id })}><ClassLink id={d.id} name={d.name} inside /></Link> },
    { key: "taken", label: "Register", keep: true, status: true, width: "9rem", value: (d) => (taken(d) ? "taken" : "not taken"), cell: (d) => <StatusChip state={taken(d) ? "done" : "waiting"} words={taken(d) ? "taken" : "not taken"} compact /> },
    { key: "here", label: "Here", keep: true, num: true, width: "5rem", value: (d) => count(d, "here") },
    { key: "away", label: "Away", keep: true, num: true, width: "5rem", value: (d) => count(d, "away") },
    { key: "late", label: "Late", keep: true, num: true, width: "5rem", value: (d) => count(d, "late") },
    { key: "gate-in", label: "In at the gate", keep: true, num: true, width: "8rem", value: (d) => gate.get(d.id)?.in ?? 0 },
    { key: "gate-absent", label: "Absent in the file", keep: true, num: true, width: "9rem", value: (d) => gate.get(d.id)?.absent ?? 0 },
  ];
  const day = open ? days.find((d) => d.id === open) : null;
  const untaken = days.filter((d) => !taken(d));
  const missing = untaken.length;
  const gateIn = untaken.reduce((n, d) => n + (gate.get(d.id)?.in ?? 0), 0);
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const takeaway = [
    silent.length ? `${plural(silent.length, "child is", "children are")} away and no parent has told us.` : "",
    missing ? `${plural(missing, "class has", "classes have")} not taken the register${gateIn ? `; the gate file shows ${gateIn} in` : ""}.` : "",
  ].filter(Boolean).join(" ") || "Every class has taken the register.";
  const ordered = [...days].sort((a, b) => Number(taken(a)) - Number(taken(b)) || a.name.localeCompare(b.name));
  return (
    <>
      <p><strong>{takeaway}</strong></p>
      <form method="get" action={HERE} className="flex flex-wrap items-end gap-[var(--space-2)]">
        <div className="b-field">
          <label htmlFor="on">Day</label>
          <input id="on" name="on" type="date" max={today} defaultValue={on} className="input" />
        </div>
        <Button type="submit" variant="outline">Show</Button>
      </form>
      <StatTiles label="Register summary" stats={stats} />
      {/* the region stays (u190 #7 reads it), but with no child in it it is one quiet line, not an empty box over the table (live, 10 Dec) */}
      <section aria-label="Away, and no parent has told us" className="grid gap-[var(--space-2)]">
        {silent.length ? (
          <>
            <h2>Away, and no parent has told us</h2>
            <DataTable label="Away, not told" columns={silentCols} rows={silent} rowKey={(r) => r.kid.id} limit={Math.max(1, silent.length)} tone={() => undefined} more={{ page: 1, href: () => at({}) }} select={showOnly<Silent>("away-pick", (r) => r.kid.id, (r) => r.kid.name, "Show their days")} />
          </>
        ) : (
          <p className="text-[var(--ink-muted)]">No child is away without a word from home.</p>
        )}
      </section>
      <section aria-label="Classes" className="grid gap-[var(--space-2)]">
        <h2>Classes</h2>
        {days.length ? (
          <DataTable
            label="Classes, register"
            columns={classCols}
            rows={ordered}
            rowKey={(d) => d.id}
            limit={Math.max(1, ordered.length)}
            tone={() => undefined}
            more={{ page: 1, href: () => at({}) }}
            selected={(d) => d.id === day?.id}
            // what is left to take first, then what is done, each under its own heading and count
            folds={(
              [
                ["open", "Register not taken", ordered.filter((d) => !taken(d))],
                ["done", "Register taken", ordered.filter(taken)],
              ] as const
            )
              .filter(([, , rows]) => rows.length)
              .map(([key, words, rows]) => ({ key, open: true, rows: [...rows], head: <h3 className="b-grp-h" data-group={key}>{words} <span className="b-count">{rows.length}</span></h3> }))}
            actions={(d) => (d.id === day?.id ? <Link href={at({ class: undefined })} className="btn secondary">Close</Link> : <ActionLink kind="take" small href={`${at({ class: d.id })}#register`}>{taken(d) ? "Change" : "Take"}</ActionLink>)}
            actionsWidth="8rem"
            tableClass="words"
            wide
            // the register opens in place, under its class's row (ADR 0213: no page jump)
            extras={{ expand: (d) => (d.id === day?.id ? <div id="register" aria-label={`${d.name} register`} className="scroll-mt-[var(--space-4)] grid gap-[var(--space-2)] py-[var(--space-2)]"><h3>{d.name} register</h3><p>{d.takenAt ? <>Register taken at {d.takenAt} by <EntityLink kind="staff" id={d.takenById}>{d.takenBy}</EntityLink>.</> : "Register not taken yet."}</p>{marks(d, d.id, on)}</div> : null) }}
          />
        ) : (
          <EmptyState>No class has a child on its roll this day.</EmptyState>
        )}
      </section>
    </>
  );
}
