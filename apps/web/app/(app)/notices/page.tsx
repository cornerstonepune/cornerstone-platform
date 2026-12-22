// /notices (ADR 0193, ADR 0243, ADR 0257): one place to tell families something. Notices and Messages were two pages; now one.
// Top: the writer (the words on the left; who it is for, how it goes and what parents see in the panel beside it). Below: every notice
// and message in ONE table, with filter tags (waiting, live, past) and the next step on each row: Test, Approve (a founder), Stop,
// Withdraw. Home page only publishes at once, as before; email and WhatsApp are tested and approved first. Staff without the right
// `notices` are shown NotYours.
import { Screen } from "@/components/app-frame";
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
import { dateWords } from "@/lib/week";
import { choices, isOwner } from "../messages/data";
import { ApproveStep, StopStep, TestStep } from "../messages/row-actions";
import { Composer } from "./composer";
import { NoticesTabs } from "./notices-tabs";
import { noticeRows, type Row, type Stand } from "./data";
import { WithdrawButton } from "./notice-forms";

const HERE = "/notices";
const NUMBER = "+91 91563 78364";
const WAY: Record<string, string> = { home: "Home", email: "Email", whatsapp: "WhatsApp" };
const WAY_ICON: Record<string, IconName> = { home: "notices", email: "email", whatsapp: "whatsapp" };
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

export default async function Notices({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireStaff();
  if (!(await requireRight("notices"))) return <NotYours what="Notices" right />;
  const q = await searchParams;
  const [{ rows }, g, ch, owner] = await Promise.all([noticeRows(), grades(), choices(), me.id ? isOwner(me.id) : Promise.resolve(false)]);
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
  const nowrap = (s: string) => <span className="whitespace-nowrap">{s}</span>;
  const columns: Column<Row>[] = [
    { key: "day", label: "Day", keep: true, width: "7rem", value: (r) => r.day, cell: (r) => nowrap(dateWords(r.day)) },
    {
      key: "title",
      label: "Title",
      keep: true,
      value: (r) => r.title,
      cell: (r) => (
        <span className="font-semibold">
          {r.title}
          {r.file ? <span className="ml-[var(--space-1)] font-normal text-[var(--ink-muted)]" title={r.file}>📎</span> : null}
        </span>
      ),
    },
    {
      key: "for",
      label: "For",
      keep: true,
      width: "10rem",
      value: (r) => (r.grades ?? ["Whole school"]).join(" "),
      cell: (r) => (
        <span className="inline-flex flex-wrap items-center gap-[var(--space-1)]">
          {r.grades ? r.grades.map((c) => <GradeChip key={c} grade={c} label={g.name(c)} />) : "Whole school"}
          {r.narrowed ? <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">narrowed</span> : null}
        </span>
      ),
    },
    {
      key: "how",
      label: "How",
      keep: true,
      width: "9rem",
      value: (r) => r.ways.map((w) => WAY[w]).join(" "),
      cell: (r) => (
        <span className="inline-flex flex-wrap gap-[var(--space-1)]" data-ways={r.ways.join(" ")}>
          {r.ways.map((w) => (
            <span key={w} className="b-svc" data-way={w}>
              <Icon name={WAY_ICON[w]} size={ICON_SIZE.table} />
              {WAY[w]}
            </span>
          ))}
        </span>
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
    { key: "by", label: "By", width: "6rem", phone: false, value: (r) => r.by },
    { key: "state", label: "State", keep: true, status: true, width: "11rem", value: (r) => r.stand, cell: (r) => <State r={r} /> },
    {
      key: "do",
      label: "Do",
      keep: true,
      width: "13rem",
      value: () => "",
      cell: (r) => {
        const m = r.message;
        if (m && m.state === "draft")
          return (
            <span className="inline-flex flex-wrap gap-[var(--space-1)]">
              {m.template_state !== "rejected" && !m.tested_at ? <TestStep id={m.id} email={me.email} ways={m.channels} /> : null}
              {owner && m.tested_at && (!m.channels.includes("whatsapp") || m.template_state === "approved") ? (
                <ApproveStep id={m.id} said={`"${m.title}" goes by ${m.channels.map((c) => WAY[c]).join(", ")} to the families picked when it was written.`} />
              ) : null}
              <StopStep id={m.id} />
            </span>
          );
        if (m && m.state === "sending") return <StopStep id={m.id} />;
        if (r.notice && r.stand === "live") return <WithdrawButton id={r.notice.id} title={r.title} />;
        return null;
      },
    },
  ];
  const waiting = count("waiting");
  return (
    <Screen stage="Parents" title="Notices" purpose="Tell families something once: on their Home page, and by email and WhatsApp when you pick them." next={null}>
      <NoticesTabs />
      {q.refused ? (
        <Notice tone="terracotta" alert>
          {REFUSED[q.refused] ?? REFUSED.other}
        </Notice>
      ) : q.done && DONE[q.done] ? (
        <Notice tone="neem">{DONE[q.done]}</Notice>
      ) : null}
      <Section title="Write a notice" why="Home page only goes up at once. Email and WhatsApp are tested on you first, then a founder approves." label="Write a notice">
        <Composer choices={ch} number={NUMBER} />
      </Section>
      <Section title="All notices" id="all" count={rows.length} why={waiting ? `${waiting} waiting on a test or a founder. Newest first.` : "Newest first."} label="Notices">
        <FilterBar action={HERE} filters={[]} segments={segments} inline />
        {shown.length ? (
          <DataTable label="Notices" columns={columns} rows={shown} rowKey={(r) => r.key} limit={shown.length} wide />
        ) : (
          <EmptyState>{rows.length ? "Nothing here. Pick All to see every notice." : "No notice yet. Write one above."}</EmptyState>
        )}
        {waiting && !owner ? <Notice tone="neem">Only a founder (Owner) can approve a notice that goes by email or WhatsApp.</Notice> : null}
      </Section>
    </Screen>
  );
}
