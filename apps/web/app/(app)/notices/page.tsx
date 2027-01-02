// /notices (ADR 0193, ADR 0243, ADR 0257): one place to tell families something. Notices and Messages were two pages; now one.
// Top: the writer (the words on the left; who it is for, how it goes and what parents see in the panel beside it). Below: every notice
// and message in ONE table, with filter tags (waiting, live, past) and the next step on each row: Test, Approve (a founder), Stop,
// Withdraw. Home page only publishes at once, as before; email and WhatsApp are tested and approved first. Staff without the right
// `notices` are shown NotYours.
import { Screen } from "@/components/app-frame";
import { CueRow, DayTile, Fact } from "@/components/cue";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar, type Segments } from "@/components/filter-bar";
import { GradeChip } from "@/components/grade-chip";
import { NotYours } from "@/components/not-yours";
import { Notice } from "@/components/parts";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { ICON_SIZE, Icon, type IconName } from "@/lib/icons";
import { grades } from "@/lib/queries";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { choices, isOwner } from "../messages/data";
import { ApproveStep, StopStep, TestStep } from "../messages/row-actions";
import { Composer } from "./composer";
import { NoticesTabs } from "./notices-tabs";
import { noticeRows, type Row, type Stand } from "./data";
import { WithdrawButton } from "./notice-forms";

const HERE = "/notices";
const NUMBER = "+91 91563 78364";
const WAY: Record<string, string> = { home: "Home", email: "Email", whatsapp: "WhatsApp" };
const WAY_ICON: Record<string, IconName> = { home: "parent", email: "email", whatsapp: "whatsapp" };
const REFUSED: Record<string, string> = {
  title: "Give it a title of up to 80 characters.",
  words: "Give it words, up to 600 characters.",
  grades: "That grade is not one of the school's.",
  date: "The day cannot be before today.",
  gone: "That notice was already withdrawn.",
  right: "Notices are not yours to write.",
  other: "That was refused: nothing was changed.",
};
const DONE: Record<string, string> = { published: "Published. Families see it on their Home page now.", withdrawn: "Withdrawn." };
const SHOWS: Record<string, { label: string; keeps: Stand[] }> = {
  waiting: { label: "Waiting", keeps: ["waiting", "sending"] },
  live: { label: "Live", keeps: ["live"] },
  past: { label: "Past", keeps: ["past", "stopped"] },
};

/** What a message still waits on, in words. */
function next(r: Row): string {
  const m = r.message;
  if (!m) return "";
  if (m.channels.includes("whatsapp")) {
    if (m.template_state === "rejected") return "Meta refused: rewrite it";
    if (m.template_state !== "approved") return "Meta checking WhatsApp";
  }
  return m.tested_at ? "tested · founder approves" : "send yourself the test";
}

function State({ r }: { r: Row }) {
  if (r.stand === "waiting") return <StatusChip state="waiting" words={next(r)} compact wrap />;
  if (r.stand === "sending") return <StatusChip state="waiting" words={`sending · ${r.message?.queued ?? 0} to go`} compact wrap />;
  if (r.stand === "live") return <StatusChip state="approved" words="live" compact />;
  if (r.stand === "stopped") return <StatusChip state="stopped" words="stopped" compact />;
  return <StatusChip state="notYet" words={r.notice?.withdrawn_at ? "withdrawn" : r.message && !r.notice ? "sent" : "past"} compact />;
}

/** "2027-01" → "January". */
const careMonth = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });

export default async function Notices({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireStaff();
  if (!(await requireRight("notices"))) return <NotYours what="Notices" right />;
  const q = await searchParams;
  const forCare = /^\d{4}-(0[1-9]|1[0-2])$/.test(q.care ?? "") ? q.care : undefined; // the daycare list's month, its families still to book picked
  const [{ rows }, g, ch, owner] = await Promise.all([noticeRows(), grades(), choices(forCare), me.id ? isOwner(me.id) : Promise.resolve(false)]);
  const show = SHOWS[q.show ?? ""] ? (q.show as string) : "all";
  const shown = show === "all" ? rows : rows.filter((r) => SHOWS[show].keeps.includes(r.stand));
  const count = (k: string) => rows.filter((r) => SHOWS[k].keeps.includes(r.stand)).length;
  const segments: Segments[] = [
    {
      name: "show",
      label: "Show",
      all: { value: "all", label: "All", count: rows.length },
      options: Object.entries(SHOWS).map(([value, s]) => ({ value, label: s.label, count: count(value), state: value === "waiting" && count(value) ? ("wait" as const) : undefined })),
      value: show,
    },
  ];
  const columns: Column<Row>[] = [
    {
      key: "title",
      label: "Notice",
      keep: true,
      line: true,
      value: (r) => r.title,
      cell: (r) => (
        <CueRow lead={<DayTile date={r.day} />} title={r.title}>
          {r.grades ? r.grades.map((c) => <GradeChip key={c} grade={c} label={g.name(c)} />) : r.care ? null : <Fact icon="service-school">Whole school</Fact>}
          {r.care ? <Fact icon="filter">{r.careWaits ? `${careMonth(r.care)} not booked yet` : `${careMonth(r.care)} daycare families`}</Fact> : null}
          {r.narrowed ? <Fact icon="filter">narrowed</Fact> : null}
          <span className="inline-flex flex-wrap gap-[var(--space-1)]" data-ways={r.ways.join(" ")}>
            {r.ways.map((w) => (
              <span key={w} className="b-svc" data-way={w}>
                <Icon name={WAY_ICON[w]} size={ICON_SIZE.table} />
                {WAY[w]}
              </span>
            ))}
          </span>
          {r.file ? <Fact icon="attached">{r.file}</Fact> : null}
          {r.by ? <Fact icon="educator">{r.by}</Fact> : null}
        </CueRow>
      ),
    },
    {
      key: "sent",
      label: "Sent",
      num: true,
      width: "8rem",
      value: (r) => (r.emails?.[0] ?? 0) + (r.whatsapp?.[0] ?? 0),
      cell: (r) =>
        r.emails || r.whatsapp ? (
          <span className="grid justify-items-end whitespace-nowrap text-[length:var(--text-label)]">
            {r.emails ? <span>{`${r.emails[0]} / ${r.emails[1]} email`}</span> : null}
            {r.whatsapp ? <span>{`${r.whatsapp[0]} / ${r.whatsapp[1]} WhatsApp`}</span> : null}
          </span>
        ) : (
          "—"
        ),
    },
    { key: "state", label: "State", keep: true, status: true, width: "11rem", value: (r) => r.stand, cell: (r) => <State r={r} /> },
  ];
  const act = (r: Row) => {
    const m = r.message;
    if (m && m.state === "draft")
      return (
        <span className="inline-flex flex-wrap gap-[var(--space-1)]">
          {m.template_state !== "rejected" && !m.tested_at ? <TestStep id={m.id} email={me.email} ways={m.channels} /> : null}
          {owner && m.tested_at && (!m.channels.includes("whatsapp") || m.template_state === "approved") ? (
            <ApproveStep id={m.id} said={`"${m.title}" goes by ${m.channels.map((c) => WAY[c]).join(", ")} to ${r.care && r.careWaits ? `the families who have not yet booked ${careMonth(r.care)}’s daycare or clubs, nobody else` : r.care ? `the families on ${careMonth(r.care)}’s daycare list, nobody else` : "the families picked when it was written"}.`} />
          ) : null}
          <StopStep id={m.id} />
        </span>
      );
    if (m && m.state === "sending") return <StopStep id={m.id} />;
    if (r.notice && r.stand === "live") return <WithdrawButton id={r.notice.id} title={r.title} />;
    return null;
  };
  const waiting = count("waiting");
  return (
    <Screen stage="" title="Notices" purpose="" next={null}>
      <NoticesTabs />
      {q.refused ? (
        <Notice tone="terracotta" alert>
          {REFUSED[q.refused] ?? REFUSED.other}
        </Notice>
      ) : q.done && DONE[q.done] ? (
        <Notice tone="neem">{DONE[q.done]}</Notice>
      ) : null}
      <Section title="Write a notice" label="Write a notice">
        <Composer choices={ch} number={NUMBER} forClass={q.class} forCare={forCare} />
      </Section>
      <Section title="All notices" id="all" count={rows.length} label="Notices">
        <FilterBar action={HERE} filters={[]} segments={segments} inline />
        {shown.length ? (
          <DataTable label="Notices" columns={columns} rows={shown} rowKey={(r) => r.key} limit={shown.length} tableClass="b-cuelist" actions={act} actionsWidth="13rem" tone={() => undefined} />
        ) : (
          <EmptyState>{rows.length ? "Nothing here. Pick All to see every notice." : "No notice yet. Write one above."}</EmptyState>
        )}
        {waiting && !owner ? <Notice tone="neem">Only a founder (Owner) can approve a notice that goes by email or WhatsApp.</Notice> : null}
      </Section>
    </Screen>
  );
}
