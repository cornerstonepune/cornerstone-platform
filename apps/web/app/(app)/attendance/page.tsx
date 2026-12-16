// Attendance, /attendance (ADR 0190; design/wireframes/SO-attendance.html): one page under Teaching with three tabs. Today is the morning
// register (`today.tsx`, ADR 0166, unchanged); Overview and Children read the engine's numbers over a term picker and a class filter. A
// coordinator also loads the school's attendance report here ("Load attendance report": a dry run first). `/children/register` leads here.
import type { ReactNode } from "react";
import { Screen } from "@/components/app-frame";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { Notice } from "@/components/parts";
import { Button } from "@/components/ui/button";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { myDesk } from "@/lib/desk";
import { EngineDown } from "@/lib/engine";
import { namesMayShow, school } from "@/lib/queries-coordinator";
import { requireRight } from "@/lib/rights";
import { schoolToday, schoolZone } from "@/lib/school-clock";
import { ChildrenTab, sortKey } from "./children-tab";
import { realDate, registerCounts } from "./data";
import { OverviewTab } from "./overview";
import { classNames, readOverview } from "./read";
import { LoadReport } from "./report";
import { Today } from "./today";

type Q = Record<string, string | undefined>;
const HERE = "/attendance";
const TABS = [
  ["today", "Today's register"],
  ["overview", "Overview"],
  ["children", "Children"],
] as const;
type Tab = (typeof TABS)[number][0];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = 86_400_000;

export default async function Attendance({ searchParams }: { searchParams: Promise<Q> }) {
  const [me, q] = await Promise.all([requireStaff(), searchParams]);
  const right = await requireRight("register");
  const tab: Tab = TABS.some(([t]) => t === q.tab) ? (q.tab as Tab) : "today";
  const [office, today] = await Promise.all([namesMayShow(), schoolToday()]);
  const purpose = tab === "today" ? (office ? "Who is away today, and whether a parent has told us." : "Take the morning register: Here, Away or Late for each child.") : "How each class and child has been coming this term.";
  const frame = (body: ReactNode) => (
    <Screen stage="Teaching" title="Attendance" purpose={purpose} next={null} action={office && tab !== "today" ? <LoadReport /> : undefined}>
      {body}
    </Screen>
  );
  if (!right) return <NotYours what="Attendance" right />;

  const tabs = (
    <nav aria-label="Attendance tabs" className="b-tabs">
      {TABS.map(([t, label]) => (
        <Link key={t} href={t === "today" ? HERE : `${HERE}?tab=${t}`} className="b-tab" aria-current={t === tab ? "page" : undefined} data-tab={t}>
          {label}
        </Link>
      ))}
    </nav>
  );
  if (tab === "today")
    return frame(
      <>
        {tabs}
        <Today me={me} q={q} />
      </>,
    );

  // the term picker (default: this school year so far) and the class filter
  const [year] = await sql<{ from: string }[]>`select starts_on::text as from from academic_year where tenant_id = ${school()} and ${today}::date between starts_on and ends_on limit 1`;
  const to = realDate(q.to ?? "") ? q.to! : today;
  let from = realDate(q.from ?? "") ? q.from! : (year?.from ?? `${today.slice(0, 4)}-01-01`);
  if (from > to || (Date.parse(to) - Date.parse(from)) / DAY > 399) from = new Date(Date.parse(to) - 399 * DAY).toISOString().slice(0, 10);
  const desk = await myDesk();
  const wanted = (q.class ?? "").trim();
  const pick = desk.classes.find((c) => c.id === wanted || (wanted && (c.label === wanted || c.name === wanted || c.name.endsWith(` ${wanted}`)))) ?? null;
  const at = (to2: Q) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ tab, from: q.from, to: q.to, class: pick?.id ?? (UUID.test(wanted) ? wanted : undefined), sort: q.sort, dir: q.dir, ...to2 })) if (v) p.set(k, v);
    return `${HERE}?${p}`;
  };
  let body: ReactNode;
  let ov: Awaited<ReturnType<typeof readOverview>> = null;
  let down: string | null = null;
  if (!(wanted && !pick && !office)) {
    try {
      ov = await readOverview(me.email, from, to, pick?.id ?? (UUID.test(wanted) ? wanted : null), office ? null : desk.classes.map((c) => c.id));
    } catch (e) {
      if (!(e instanceof EngineDown)) throw e;
      down = e.message;
    }
  }
  if (down) body = <EmptyState>{down}</EmptyState>;
  else if (!ov) body = <Notice tone="terracotta" alert>This class is not yours: nothing is shown.</Notice>;
  else {
    const names = await classNames(ov.classes.map((c) => ({ class_id: c.class_id, grade: c.grade, section: c.section })));
    const ids = ov.classes.map((c) => c.class_id);
    const withToday = tab === "overview" && ov.start <= ov.today && ov.today <= ov.end;
    const reg = withToday ? await registerCounts(ov.today, ids, me.email, await schoolZone()) : new Map();
    // the same school percent over the period just before this one, of the same length, for the change on the first tile
    let prev: number | null = null;
    if (tab === "overview") {
      const span = Math.round((Date.parse(ov.end) - Date.parse(ov.start)) / DAY) + 1;
      const pEnd = new Date(Date.parse(ov.start) - DAY).toISOString().slice(0, 10);
      const pStart = new Date(Date.parse(ov.start) - span * DAY).toISOString().slice(0, 10);
      prev = (await readOverview(me.email, pStart, pEnd, pick?.id ?? (UUID.test(wanted) ? wanted : null), office ? null : desk.classes.map((c) => c.id)).catch(() => null))?.school_pct ?? null;
    }
    body =
      tab === "overview" ? (
        <OverviewTab ov={ov} email={me.email} names={names} at={at} load={office ? <LoadReport /> : undefined} reg={reg} prev={prev} why={typeof q.why === "string" ? q.why : undefined} />
      ) : (
        <ChildrenTab ov={ov} email={me.email} names={names} at={at} sort={sortKey(q.sort)} desc={q.dir === "desc"} load={office ? <LoadReport /> : undefined} only={([] as string[]).concat((q as Record<string, string | string[] | undefined>).only ?? []).filter((x) => UUID.test(x))} />
      );
  }
  return frame(
    <>
      {tabs}
      <form method="get" action={HERE} className="flex flex-wrap items-end gap-[var(--space-2)]">
        <input type="hidden" name="tab" value={tab} />
        <div className="b-field">
          <label htmlFor="from">From</label>
          <input id="from" name="from" type="date" max={today} defaultValue={from} className="input" />
        </div>
        <div className="b-field">
          <label htmlFor="to">To</label>
          <input id="to" name="to" type="date" max={today} defaultValue={to} className="input" />
        </div>
        {desk.classes.length > 1 ? (
          <div className="b-field">
            <label htmlFor="class">Class</label>
            <select id="class" name="class" defaultValue={pick?.id ?? ""} className="input">
              <option value="">{office ? "All classes" : "All my classes"}</option>
              {desk.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <Button type="submit" variant="outline">
          Show
        </Button>
      </form>
      {body}
    </>,
  );
}
