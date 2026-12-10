// /notices (ADR 0193): the office writes a notice, the families it is for see it on their Home page. A compact form (title, words, a day,
// who it is for) with Publish behind a confirm that says how many families will see it; below it the live and past notices, each
// withdrawn behind a confirm. Staff without the right `notices` are shown NotYours. Nothing is sent on WhatsApp.
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { GradeChip } from "@/components/grade-chip";
import { NotYours } from "@/components/not-yours";
import { Notice } from "@/components/parts";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { grades } from "@/lib/queries";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";
import { notices, staffNames, type Notice as Row } from "./data";
import { PublishForm, WithdrawButton } from "./notice-forms";

const REFUSED: Record<string, string> = {
  title: "Give it a title of up to 80 characters.",
  words: "Give it words, up to 600 characters.",
  grades: "That grade is not one of the school's.",
  date: "The day cannot be before today.",
  gone: "That notice was already withdrawn.",
  right: "Notices are not yours to write.",
  other: "That was refused: nothing was changed.",
};
const DONE: Record<string, string> = { published: "Published. Families will see it on their Home page.", withdrawn: "Withdrawn." };

export default async function Notices({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireStaff();
  if (!(await requireRight("notices"))) return <NotYours what="Notices" right />;
  const q = await searchParams;
  const [rows, who, g] = await Promise.all([notices(), staffNames(), grades()]);
  const live = rows.filter((n) => n.live).length;
  const columns: Column<Row>[] = [
    { key: "day", label: "Day", keep: true, width: "8rem", value: (n) => n.on_date ?? n.published_at.slice(0, 10), cell: (n) => dateWords((n.on_date ?? n.published_at).slice(0, 10)) },
    { key: "title", label: "Title", keep: true, value: (n) => n.title },
    {
      key: "grades",
      label: "For",
      keep: true,
      width: "12rem",
      value: (n) => (n.grades ?? ["Whole school"]).join(" "),
      cell: (n) =>
        n.grades ? (
          <span className="inline-flex flex-wrap gap-[var(--space-1)]">
            {n.grades.map((c) => (
              <GradeChip key={c} grade={c} label={g.name(c)} />
            ))}
          </span>
        ) : (
          "Whole school"
        ),
    },
    { key: "by", label: "By", width: "9rem", value: (n) => who.get(n.published_by) ?? "" },
    {
      key: "state",
      label: "State",
      width: "7rem",
      status: true,
      keep: true,
      value: (n) => (n.withdrawn_at ? "withdrawn" : n.live ? "live" : "past"),
      cell: (n) => (n.withdrawn_at ? <StatusChip state="stopped" words="withdrawn" compact /> : n.live ? <StatusChip state="approved" words="live" compact /> : <StatusChip state="notYet" words="past" compact />),
    },
    {
      key: "withdraw",
      label: "Withdraw",
      width: "9rem",
      keep: true,
      value: (n) => (n.live ? "Withdraw" : ""),
      cell: (n) => (n.live ? <WithdrawButton id={n.id} title={n.title} /> : null),
    },
  ];
  return (
    <Screen stage="Office" title="Notices" purpose="What you write here shows on the Home page of the families it is for." next={null}>
      {q.refused ? <Notice tone="terracotta" alert>{REFUSED[q.refused] ?? REFUSED.other}</Notice> : q.done && DONE[q.done] ? <Notice tone="neem">{DONE[q.done]}</Notice> : null}
      <Section title="Write a notice" why="Families see it on their Home page until its day has passed. Nothing goes on WhatsApp." label="Write a notice">
        <PublishForm grades={g.list.map((x) => ({ code: x.code, name: x.name }))} />
      </Section>
      <Section title="Notices" count={rows.length} why={live ? `${live} live now. Newest first.` : "Newest first."} label="Notices">
        {rows.length ? <DataTable label="Notices" columns={columns} rows={rows} rowKey={(n) => n.id} limit={rows.length} more={{ page: 1, href: () => "/notices" }} /> : <EmptyState>No notice yet. Write one above: it shows on the Home page of the families it is for.</EmptyState>}
      </Section>
    </Screen>
  );
}
