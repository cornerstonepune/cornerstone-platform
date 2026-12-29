import { redirect } from "next/navigation";
import { Screen } from "@/components/app-frame";
import { Card } from "@/components/cards";
import { ChildrenTable } from "@/components/children/children-table";
import { SwitchedOff } from "@/components/children/switched-off";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import { FilterBar } from "@/components/filter-bar";
import { GradeChip } from "@/components/grade-chip";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { OutsideClasses } from "@/components/roll-line";
import { requireStaff } from "@/lib/auth";
import { childrenTable, classCards, screensOn, type ClassCard } from "@/lib/children-reads";
import { byRoll } from "@/lib/children-view";
import { mayOpen, requireRight } from "@/lib/rights";
import { schoolRoll } from "@/lib/roll";

const kids = (n: number) => `${n} ${n === 1 ? "child" : "children"}`;
/** Where a class is today, from its register: nothing on a day with no school and nothing marked. */
const today = (c: ClassCard) => {
  if (!c.here && !c.away) return c.schoolDay ? "Attendance not taken yet" : "";
  const away = c.away ? `${c.away} away` : "";
  return !c.away && c.here === c.n ? "All here today" : `${c.here} here${away ? `, ${away}` : ""} today`;
};

// Children (ADR 0320; Nimish, 29 Dec 2026: "something more foundational... a tree where you keep on clicking things and it lands at a
// certain child"): the classes of each campus as cards, a class opens its children, a child opens their page. A name typed in the box
// finds the child in any class. A person with one class lands in it.
export default async function Children({ searchParams }: { searchParams: Promise<{ q?: string; cls?: string }> }) {
  const me = await requireStaff();
  if (!(await requireRight("children"))) return <NotYours what="Children" right />;
  if (!(await screensOn())) return <SwitchedOff title="Children" stage="" />;
  const sp = await searchParams;
  const q = sp.q?.trim();
  // an address from before a class had its own list
  if (!q && sp.cls && /^[0-9a-f-]{36}$/i.test(sp.cls)) redirect(`/children/${sp.cls}`);
  const classes = await classCards({ ...me, email: me.email });
  if (!q && classes.length === 1) redirect(`/children/${classes[0].id}`);
  const search = <FilterBar action="/children" filters={[]} unboxed search={{ name: "q", value: q, placeholder: "Find a child by name", label: "Search by name or Sr. No.", wide: true }} />;
  if (q) {
    const [t, reports] = await Promise.all([childrenTable({ ...me, email: me.email }, { q }), mayOpen("/growth/child/parent")]);
    const order = new Map(t.classes.map((c, i) => [c.id, i]));
    const rows = [...t.rows].sort((a, b) => order.get(a.classId)! - order.get(b.classId)! || byRoll(a, b));
    return (
      <Screen stage={`${kids(rows.length)} found`} title="Children" purpose="Click a child to open their page." action={null} next={null}>
        {search}
        {rows.length ? <ChildrenTable rows={rows} showClass={classes.length > 1} today={t.today} days={t.days} reports={reports} /> : <EmptyState>No child matches. Check the spelling, or go back to <Link href="/children">the classes</Link>.</EmptyState>}
      </Screen>
    );
  }
  const total = classes.reduce((n, c) => n + c.n, 0);
  const campuses = [...new Set(classes.map((c) => c.campus))];
  // the whole school in view: say how its children sit in the roll, so 133 here and 144 on Families read as one whole (ADR 0271)
  const roll = me.role === "coordinator" || classes.length > 1 ? await schoolRoll() : null;
  return (
    <Screen stage={roll ? "" : kids(total)} title="Children" purpose="Click a class to see its children, or find a child by name." action={null} next={null}>
      {classes.length === 0 ? (
        <EmptyState>No class linked to you. The coordinator links you to the classes you teach.</EmptyState>
      ) : (
        <>
          {search}
          {campuses.map((campus) => {
            const here = classes.filter((c) => c.campus === campus);
            return (
              <section key={campus} aria-label={campus} className="grid gap-[var(--space-2)]">
                <h2 className="m-0 text-[length:var(--text-title-section)]">{campus} <span className="b-muted font-normal">{kids(here.reduce((n, c) => n + c.n, 0))}</span></h2>
                <div className="b-classes">
                  {here.map((c) => (
                    <Card key={c.id} href={`/children/${c.id}`} className="b-class" data-class={c.label}>
                      <GradeChip grade={c.grade} label={c.name} />
                      <span className="b-class-n"><b>{c.n}</b> {c.n === 1 ? "child" : "children"}</span>
                      {today(c) ? <span className="b-muted">{today(c)}</span> : null}
                      {c.educators.length ? <span className="b-muted">{c.educators.length === 1 ? "Educator: " : "Educators: "}{c.educators.map((name, i) => <span key={name}>{i ? ", " : ""}<EntityLink kind="staff" id={null} inside>{name}</EntityLink></span>)}</span> : null}
                    </Card>
                  ))}
                </div>
              </section>
            );
          })}
          {roll ? <OutsideClasses roll={roll} /> : null}
        </>
      )}
    </Screen>
  );
}
