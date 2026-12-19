import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { Section } from "@/components/section";
import { requireStaff } from "@/lib/auth";
import { logLines, type LogLine } from "@/lib/ask";
import { askOpen, needRight, requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";

// Work › Ask › Everyone's questions (ADR 0264): for leaders (right `events`) to tune the assistant: what was asked, what it said, where it
// looked, what it cost and the thumbs. A child is "Child A" here and nobody is named: only the role of the person who asked.
export default async function AskLog() {
  await requireStaff();
  await needRight("work");
  if (!(await askOpen()) || !(await requireRight("events"))) return <Screen stage="Work" title="Everyone's questions" purpose="For leaders who run events."><EmptyState>Not yours to open. Leaders who run events read this.</EmptyState></Screen>;
  const rows = await logLines();
  const cols: Column<(typeof rows)[number]>[] = [
    { key: "q", label: "Question", keep: true, value: (r) => r.question, cell: (r) => <span data-ask-log-q>{r.question}</span> },
    { key: "intent", label: "Read as", width: "7rem", value: (r) => r.intent },
    { key: "a", label: "Answer", value: (r) => r.answer, cell: (r) => <span className="whitespace-pre-line">{r.answer}</span> },
    { key: "src", label: "Sources", width: "7rem", num: true, value: (r) => r.links.length },
    { key: "by", label: "Role", width: "8rem", value: (r) => r.role_code },
    { key: "thumb", label: "Helpful", width: "6rem", value: (r: LogLine) => (r.helpful === true ? "Yes" : r.helpful === false ? "No" : "") },
    { key: "cost", label: "Cost ₹", width: "6rem", num: true, value: (r) => (r.cost_inr == null ? "" : Number(r.cost_inr).toFixed(2)) },
    { key: "at", label: "Asked", width: "9rem", value: (r) => r.created_at.toISOString().slice(0, 16).replace("T", " ") },
  ];
  return (
    <Screen stage="Work" title="Everyone's questions" purpose="What was asked, what the assistant said, where it looked, what it cost and the thumbs: to tune it." action={<Link href="/work/ask" className="b-btn">Back to Ask</Link>}>
      <Section title="Questions" count={rows.length} why="Newest first. Names are never kept here." label="Questions">
        {rows.length ? <DataTable label="Questions asked" rows={rows} columns={cols} rowKey={(r) => r.id} limit={rows.length} wide /> : <EmptyState>Nobody has asked yet. Questions appear here as people try the assistant.</EmptyState>}
      </Section>
    </Screen>
  );
}
