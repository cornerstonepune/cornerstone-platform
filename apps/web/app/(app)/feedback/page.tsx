import { after } from "next/server";
import { DataTable } from "@/components/data-table";
import { Screen } from "@/components/app-frame";
import { ReportForm } from "@/components/report-form";
import { EmptyState } from "@/components/empty-state";
import { Section } from "@/components/section";
import { StatusChip, type State } from "@/components/status-chip";
import { Tip } from "@/components/tip";
import { requireStaff } from "@/lib/auth";
import { deadline } from "@/lib/deadline";
import { routeOnly } from "@/lib/feedback-words";
import { limits, myReports, reporterMark, sendWaiting, type MyReport } from "@/lib/feedback";
import { type Seen } from "@/lib/feedback-words";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

// Report a problem or suggest something (goals/feed_report_from_the_tool.yaml). Nimish, 27 Oct 2026: "one can raise a
// feature request or file a bug, and that directly reaches you as an issue, and then we decide to work on it." Reached
// from the top bar of every page, which says where the person came from (`from`). Opening the page also tries again the
// notes that have not reached GitHub yet, after the page has answered.
const CHIP: Record<Seen, [State, string]> = {
  received: ["notYet", "received"],
  takenUp: ["waiting", "taken up"],
  done: ["done", "done"],
};

const columns: Column<MyReport>[] = [
  { key: "title", label: "What", value: (r) => r.title },
  { key: "route", label: "Where", value: (r) => r.route, width: "14rem" },
  { key: "on", label: "Sent", value: (r) => dateWords(r.created_at.toISOString()), width: "8rem" },
  { key: "seen", label: "State", status: true, value: (r) => r.seen, cell: (r) => <>{<StatusChip state={CHIP[r.seen][0]} words={CHIP[r.seen][1]} compact />}{r.seen === "received" ? null : <Tip term={CHIP[r.seen][1]}>{r.seen === "takenUp" ? "The team will build it." : "It is finished and live."}</Tip>}</>, width: "10rem" },
];

export default async function ReportPage({ searchParams }: Props) {
  const me = await requireStaff();
  const q = await searchParams;
  const [mine, { maxChars }] = await deadline(Promise.all([myReports(reporterMark(me.email)), limits()]));
  after(() => sendWaiting());
  return (
    <Screen
      stage="To the team"
      icon="alerts"
      title="Report a problem or suggest something"
      purpose="Tell the team what is broken or what you would like. They decide what is built."
      next={{ href: routeOnly(q.from ?? "/my-day"), label: "Back to the page you came from" }}
    >
      {/* the note and what you sent side by side (18 Dec: a form down the left of an empty page) */}
      <div className="b-pair">
      <Section title="Write a note" why="One note at a time, in your own words." label="Write a note">
        <ReportForm from={routeOnly(q.from ?? "/")} maxChars={maxChars} />
      </Section>
      <Section title="Your reports" count={mine.length} why="Newest first: the last 50 you sent." label="Your reports">
        {mine.length ? (
          <DataTable
            label="Your reports"
            columns={columns}
            rows={mine}
            rowKey={(r) => r.id}
            limit={mine.length}
            more={{ page: 1, href: () => "/feedback" }}
            extras={{ attrs: (r) => ({ "data-report": r.seen }) }}
          />
        ) : (
          <EmptyState>Nothing sent yet. What you send shows here, and whether it was taken up or done.</EmptyState>
        )}
      </Section>
      </div>
    </Screen>
  );
}
