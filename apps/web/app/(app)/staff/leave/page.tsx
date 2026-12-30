// SO-leave, /staff/leave (ADR 0167; design/wireframes/SO-leave.html): leave and cover. Everyone on the staff asks for leave
// and sees their requests (phone first); a person who decides leave (the rule `leave_decide` checks) also sees To decide,
// with one request open beside the list (`?r=`), and Cover: the next 10 school days (`?on=`) and each day's gaps. Built from
// the kit only (docs/frontend/DESIGN.md §0). What it shows: names of staff (through `staffList()`), their notes.
import { KeepTyped } from "@/components/keep-typed";
import { EntityLink } from "@/components/entity-link";
import { NotYours } from "@/components/not-yours";
import { requireRight } from "@/lib/rights";
import { Fragment, type ReactNode } from "react";
import { Screen } from "@/components/app-frame";
import { AttendanceTabs } from "@/components/attendance-tabs";
import { DataTable } from "@/components/data-table";
import { DetailPanel } from "@/components/detail-panel";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { Notice } from "@/components/parts";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { ActionButton } from "@/components/ui/action";
import { Button } from "@/components/ui/button";
import { requireStaff } from "@/lib/auth";
import { Icon } from "@/lib/icons";
import type { Column } from "@/lib/ux-rules";
import { DAY_MONTH, dashed, dateWords } from "@/lib/week";
import { askLeave, decideLeave, nameCover, withdrawLeave } from "./actions";
import { dates, KIND, PART } from "./words";
import { className, cover, gaps, mayDecide, myRequests, names, oneRequest, realDay, stripDays, waitingOthers, type Gap, type Request } from "./data";

type Q = Record<string, string | undefined>;
const HERE = "/staff/leave";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REFUSED: Record<string, string> = {
  overlap: "You have already asked for some of those days.",
  order: "The last day is before the first.",
  half: "A half day is one day.",
  date: "Pick a real date: nothing was sent.",
  withdraw: "Only the person who asked withdraws a request.",
  reason: "Say why: nothing was declined.",
  only: "Only a coordinator or the head decides leave.",
  own: "You can't decide your own request.",
  nocover: "Only a coordinator or the head names a cover.",
  other: "That was refused: nothing was changed.",
  decided: "That request was already decided.",
  past: "A cover is named for today or a later day.",
};
const DONE: Record<string, string> = { asked: "Sent to the coordinator.", approved: "Approved.", declined: "Declined.", withdrawn: "Withdrawn." };

const SHORT = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }).replace(DAY_MONTH, dashed).replace(",", "");
const NOMONTH = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long" });
const daysWords = (r: Request) => (r.part === "whole" ? String(r.days) : "½");
const chip = (status: string) =>
  status === "approved" ? <StatusChip state="approved" compact /> : status === "waiting" ? <StatusChip state="waiting" compact /> : status === "declined" ? <StatusChip state="fixThis" words="declined" compact /> : <StatusChip state="stopped" words="withdrawn" compact />;

export default async function Leave({ searchParams }: { searchParams: Promise<Q> }) {
  const me = await requireStaff();
  if (!(await requireRight("leave"))) return <NotYours what="Leave" right />;
  const q = await searchParams;
  if (!me.id) return <Screen stage="" title="Leave" purpose="Ask for leave and see the answer." next={null}><EmptyState>Leave is asked by a member of staff signed in with their own account.</EmptyState></Screen>;
  const decides = await mayDecide(me.id);
  const r = decides && UUID.test(q.r ?? "") ? q.r! : null;
  const on = realDay(q.on) ? q.on : null;
  const [outcomeNotice, mine, panel, decide] = await Promise.all([
    outcome(q),
    myRequests(me.id),
    r ? requestPanel(r, me.id) : undefined,
    decides ? deciding(me.id, on) : null,
  ]);
  const last = mine[0];
  const takeaway = decide ? decide.takeaway : last ? `Your leave on ${NOMONTH(last.from_on)} ${last.status === "waiting" ? "waits for the coordinator" : `was ${last.status}`}.` : null;
  const ask = (
    <Section key="ask" title="Ask for leave" why="It goes to the coordinator, who approves or declines it here." label="Ask for leave">
      <AskForm refused={Boolean(q.refused)} />
    </Section>
  );
  const yours = (
    <Section key="yours" title="Your requests" count={mine.length} why="Newest first. A waiting request can be withdrawn." label="Your requests">
      {mine.length ? <DataTable label="Your requests" columns={mineColumns} rows={mine} rowKey={(x) => x.id} limit={mine.length} more={{ page: 1, href: () => HERE }} /> : <EmptyState>You have not asked for leave yet. Ask here: the coordinator sees it at once.</EmptyState>}
    </Section>
  );
  return (
    <Screen stage="" title={decides ? "Staff leave and cover" : "Leave"} purpose={decides ? "Decide leave, then name who covers the gaps." : "Ask for leave and see the answer."} next={null} tabs={<AttendanceTabs on="staff" />} panel={panel}>
      {takeaway ? <p className="m-0 mb-[var(--space-3)] text-body">{takeaway}</p> : null}
      {outcomeNotice}
      {decide ? decide.node : null}
      {/* asking and your answers side by side while you have none to list (18 Dec); a list of requests takes the full width under the form */}
      {mine.length ? [ask, yours] : <div className="b-formside">{ask}{yours}</div>}
    </Screen>
  );
}

function AskForm({ refused }: { refused: boolean }) {
  const select = (name: string, label: string, options: Record<string, string>) => (
    <div className="b-field">
      <label htmlFor={`ask-${name}`}>{label}</label>
      <select id={`ask-${name}`} name={name} className="select">
        {Object.entries(options).map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </div>
  );
  return (
    <form action={askLeave} className="grid max-w-xl gap-[var(--space-2)] sm:grid-cols-2">
      <KeepTyped name="leave" refused={refused} />
      <div className="b-field">
        <label htmlFor="ask-from">From</label>
        <input id="ask-from" name="from" type="date" required />
      </div>
      <div className="b-field">
        <label htmlFor="ask-to">To</label>
        <input id="ask-to" name="to" type="date" required />
      </div>
      {select("part", "Part", PART)}
      {select("kind", "Kind", KIND)}
      <div className="b-field sm:col-span-2">
        <label htmlFor="ask-note">Note</label>
        <input id="ask-note" name="note" maxLength={500} />
      </div>
      <div className="sm:col-span-2">
        <ActionButton kind="send" primary>
          Send to the coordinator
        </ActionButton>
      </div>
    </form>
  );
}

const mineColumns: Column<Request>[] = [
  { key: "dates", label: "Dates", keep: true, width: "15rem", value: dates },
  { key: "days", label: "Days", num: true, width: "5rem", value: daysWords },
  { key: "kind", label: "Kind", width: "12rem", value: (x) => `${KIND[x.kind] ?? x.kind}${x.part === "whole" ? "" : `, ${PART[x.part].toLowerCase()}`}` },
  { key: "note", label: "Note", value: (x) => x.note },
  { key: "status", label: "Status", status: true, keep: true, width: "8rem", value: (x) => x.status, cell: (x) => chip(x.status) },
  { key: "reason", label: "Reason", width: "12rem", value: (x) => x.reason },
  {
    key: "change",
    label: "Change",
    width: "8rem",
    value: (x) => (x.status === "waiting" ? "Withdraw" : ""),
    cell: (x) =>
      x.status === "waiting" ? (
        <form action={withdrawLeave}>
          <input type="hidden" name="id" value={x.id} />
          <Button type="submit" variant="outline">
            Withdraw
          </Button>
        </form>
      ) : null,
  },
];

/** What was just done or refused (`?done=`, `?refused=` from actions.ts), said back. */
async function outcome(q: Q): Promise<ReactNode> {
  if (q.refused === "notstaff") return <Notice tone="terracotta" alert>{await whoLink(q.s, "That person")} is not on the staff.</Notice>;
  if (q.refused === "onleave") return <Notice tone="terracotta" alert>{await whoLink(q.s, "That person")} is on leave that day.</Notice>;
  if (q.refused) return <Notice tone="terracotta" alert>{REFUSED[q.refused] ?? REFUSED.other}</Notice>;
  if (q.done === "cover" && UUID.test(q.c ?? "") && realDay(q.on)) return <Notice tone="neem">{await whoLink(q.s, "Someone")} covers {await className(q.c!)} on {dateWords(q.on)}.</Notice>;
  if (q.done && DONE[q.done]) return <Notice tone="neem">{DONE[q.done]}</Notice>;
  return null;
}
const who = async (id: string | undefined) => (id && UUID.test(id) ? (await names()).get(id) : undefined);
const whoLink = async (id: string | undefined, or: string) => {
  const name = await who(id);
  return name ? <EntityLink kind="staff" id={id}>{name}</EntityLink> : or;
};

/** To decide, and Cover: only built for a person who decides. */
async function deciding(me: string, on: string | null): Promise<{ takeaway: string; node: ReactNode }> {
  const [waiting, strip, who] = await Promise.all([waitingOthers(me), stripDays(), names()]);
  const day = on ?? strip[0] ?? null;
  const from = day && day < (strip[0] ?? day) ? day : (strip[0] ?? day);
  const to = day && day > (strip.at(-1) ?? day) ? day : (strip.at(-1) ?? day);
  const [all, choices] = day && from && to ? await Promise.all([gaps(from, to), cover(day)]) : [[] as Gap[], []];
  const todays = all.filter((g) => g.on === day);
  const classes = (d: string, bare: boolean) => new Set(all.filter((x) => x.on === d && (!bare || !x.covered.length)).map((x) => x.class_id)).size;
  const open = (d: string) => classes(d, true);
  const gapsOn = (d: string) => classes(d, false);
  const days = day && !strip.includes(day) ? [...strip, day].sort() : strip;
  const uncovered = new Set(all.filter((x) => strip.includes(x.on) && !x.covered.length).map((x) => x.class_id)).size;
  const takeaway = `${waiting.length ? `${waiting.length} ${waiting.length === 1 ? "request waits" : "requests wait"} for you.` : "Nothing waits for you."} ${uncovered ? `${uncovered} ${uncovered === 1 ? "class has" : "classes have"} no cover in the next 10 school days.` : "No leave leaves a class without cover in the next 10 school days."}`;
  const people: Column<Request>[] = [
    { key: "who", label: "Person", keep: true, width: "13rem", value: (x) => who.get(x.staff_id) ?? "", cell: (x) => <EntityLink kind="staff" id={x.staff_id}>{who.get(x.staff_id) ?? "Someone"}</EntityLink> },
    { key: "dates", label: "Dates", keep: true, width: "15rem", value: dates, cell: (x) => <Link href={`${HERE}?r=${x.id}`}>{dates(x)}</Link> },
    { key: "days", label: "Days", num: true, width: "5rem", value: daysWords },
    { key: "kind", label: "Kind", width: "9rem", value: (x) => KIND[x.kind] ?? x.kind },
    { key: "note", label: "Note", value: (x) => x.note },
    { key: "answer", label: "Answer", keep: true, width: "9rem", value: () => "Approve or decline", cell: (x) => <Link href={`${HERE}?r=${x.id}`} className="btn secondary" aria-label={`Approve or decline ${who.get(x.staff_id) ?? "this request"}'s leave`}>Approve or decline</Link> },
  ];
  const row: Column<Gap>[] = [
    { key: "class", label: "Class", keep: true, width: "9rem", value: (g) => g.class_name },
    { key: "away", label: "Away", keep: true, width: "13rem", value: (g) => g.away, cell: (g) => <EntityLink kind="staff" id={g.away_id}>{g.away}</EntityLink> },
    { key: "lessons", label: "Lessons", num: true, width: "6rem", value: (g) => g.lessons },
    {
      key: "covered",
      label: "Covered by",
      value: (g) => g.covered.join(", ") || "no one yet",
      cell: (g) => (g.covered.length ? g.covered.map((n, i) => <Fragment key={g.coveredIds[i]}>{i ? ", " : null}<EntityLink kind="staff" id={g.coveredIds[i]}>{n}</EntityLink></Fragment>) : "no one yet"),
    },
    {
      key: "name",
      label: "Cover",
      keep: true,
      width: "22rem",
      value: () => "Name cover",
      cell: (g) => (
        <form action={nameCover} className="flex flex-wrap items-end gap-[var(--space-1)]">
          <input type="hidden" name="class" value={g.class_id} />
          <input type="hidden" name="on" value={g.on} />
          <select name="staff" aria-label="Cover" className="select">
            {choices.filter((c) => c.id !== g.away_id).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <Button type="submit" variant="outline">
            Name cover
          </Button>
        </form>
      ),
    },
  ];
  const node = (
    <>
      <Section title="To decide" count={waiting.length} why="Soonest first." label="To decide">
        {waiting.length ? <DataTable label="To decide" columns={people} rows={waiting} rowKey={(x) => x.id} limit={waiting.length} more={{ page: 1, href: () => HERE }} /> : <EmptyState>Nothing to decide.</EmptyState>}
      </Section>
      <Section title="Cover" why="The next 10 school days. A number on a day is classes still without an educator." label="Cover">
        <nav aria-label="Days" className="mb-[var(--space-2)] flex flex-wrap gap-[var(--space-1)]">
          {days.map((d) => (
            <Link key={d} href={`${HERE}?on=${d}`} className={d === day ? "chip on" : "chip"} aria-current={d === day ? "date" : undefined}>
              {SHORT(d)}
              {open(d) ? <StatusChip state="waiting" words={String(open(d))} compact /> : gapsOn(d) ? <StatusChip state="done" words="covered" compact /> : null}
            </Link>
          ))}
        </nav>
        {todays.length ? <DataTable label="Gaps" columns={row} rows={todays} rowKey={(g) => `${g.class_id}${g.on}${g.away_id}`} limit={todays.length} more={{ page: 1, href: () => HERE }} /> : <EmptyState>No class is left without its educator that day.</EmptyState>}
      </Section>
    </>
  );
  return { takeaway, node };
}

/** One request, open beside the list: who, dates, kind, note, and Approve / Decline (a reason is needed to decline). */
async function requestPanel(id: string, me: string): Promise<ReactNode> {
  const [x, who] = await Promise.all([oneRequest(id), names()]);
  if (!x) return <Notice tone="terracotta" alert>That request is not here.</Notice>;
  const held = x.status === "approved" ? (await gaps(x.from_on, x.to_on)).filter((g) => g.away_id === x.staff_id) : [];
  const body = (
    <div className="grid gap-[var(--space-3)]">
      <p className="m-0 flex flex-wrap items-center gap-[var(--space-1)] text-[length:var(--text-label)]">
        {chip(x.status)}
        <span>{dates(x)}</span>
        <span>{x.part === "whole" ? `${x.days} ${x.days === 1 ? "day" : "days"}` : "half day"}</span>
        <span>{KIND[x.kind] ?? x.kind}{x.part === "whole" ? "" : `, ${PART[x.part].toLowerCase()}`}</span>
      </p>
      {x.note ? <p className="m-0">{x.note}</p> : null}
      {held.length ? <p className="m-0">Classes held: {held.map((g) => `${g.class_name} on ${SHORT(g.on)}`).join(", ")}.</p> : null}
      {x.reason ? <p className="m-0">{x.reason}</p> : null}
      {x.status === "waiting" && x.staff_id !== me ? (
        <form action={decideLeave} className="grid gap-[var(--space-2)]">
          <input type="hidden" name="id" value={x.id} />
          <div className="b-field">
            <label htmlFor="reason">Reason</label>
            <input id="reason" name="reason" maxLength={500} />
          </div>
          <div className="flex flex-wrap gap-[var(--space-1)]">
            <ActionButton kind="sign" name="as" value="approved">
              Approve
            </ActionButton>
            <Button type="submit" name="as" value="declined" variant="outline">
              <Icon name="no" size={16} />
              Decline
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
  return <DetailPanel open={{ key: `leave:${x.id}`, kind: "note", title: who.get(x.staff_id) ?? "Leave request", heading: <EntityLink kind="staff" id={x.staff_id}>{who.get(x.staff_id) ?? "Leave request"}</EntityLink>, closeHref: HERE, tabs: [{ key: "request", label: "Request", body }] }} summary={{ title: "Leave", stats: [] }} />;
}
