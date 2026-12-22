import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { Section } from "@/components/section";
import { requireStaff } from "@/lib/auth";
import { deadline } from "@/lib/deadline";
import { allReports, practiceSite, type AnyReport } from "@/lib/feedback";
import { kindName, reportedBy, type NoteKind, type Seen } from "@/lib/feedback-words";
import { needRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";
import { isOwner } from "../../messages/data";
import { KindMark, Stands, STANDS } from "../../feedback/state";
import { ReportTabs } from "../../feedback/tabs";
import { decide } from "./actions";

// Every report from staff, in ticket order (ADR 0289; Nimish, 22 Dec 2026: "that gets logged as a ticket ... easier for us to start taking in
// tickets sequentially"). One list for the school's console and the practice site. School setup reads it; a founder says what happens to each.
type Props = { searchParams: Promise<{ state?: string; kind?: string }> };

const SHOWS: Record<string, readonly Seen[]> = { open: ["received", "takenUp"], received: ["received"], takenUp: ["takenUp"], done: ["done"], notNow: ["notNow"] };
/** What a founder can say next, from where the report stands. */
const NEXT: Record<Seen, readonly [Seen, string][]> = {
  received: [["takenUp", "Do it"], ["notNow", "Not now"]],
  takenUp: [["done", "Done"], ["notNow", "Not now"]],
  done: [["received", "Reopen"]],
  notNow: [["received", "Reopen"]],
};

export default async function AllReportsPage({ searchParams }: Props) {
  const me = await requireStaff();
  await needRight("setup");
  const q = await searchParams;
  const [all, owner] = await deadline(Promise.all([allReports(), me.id ? isOwner(me.id) : Promise.resolve(false)]));
  const decides = owner && !practiceSite();
  const state = q.state && Object.hasOwn(SHOWS, q.state) ? q.state : "open";
  const kinds = (["bug", "change", "feature", "question"] as NoteKind[]).filter((k) => all.some((r) => r.kind === k));
  const kind = kinds.find((k) => k === q.kind);
  const inState = all.filter((r) => SHOWS[state].includes(r.seen));
  const rows = inState.filter((r) => !kind || r.kind === kind);

  const cols: Column<AnyReport>[] = [
    { key: "number", label: "Ticket", num: true, width: "5rem", keep: true, value: (r) => r.number },
    { key: "kind", label: "Type", width: "10rem", keep: true, value: (r) => kindName(r.kind), cell: (r) => <KindMark kind={r.kind} words={kindName(r.kind)} /> },
    { key: "words", label: "What they wrote", keep: true, line: true, value: (r) => r.words, cell: (r) => <span className="whitespace-pre-line break-words">{r.words}</span> },
    { key: "shot", label: "Screenshot", width: "7rem", value: (r) => (r.shot ? "Open" : ""), cell: (r) => (r.shot ? <a href={`/feedback/shot/${r.id}`} target="_blank" rel="noopener" aria-label={`Open the screenshot of ticket ${r.number ?? ""}`}>Open</a> : null) },
    { key: "route", label: "Page", width: "11rem", value: (r) => r.route, cell: (r) => <span className="break-all">{r.route}</span> },
    { key: "by", label: "From", width: "9rem", value: (r) => reportedBy(r.role, r.classes) },
    { key: "site", label: "Site", width: "6rem", value: (r) => (r.site === "practice" ? "Practice" : "Live") },
    { key: "on", label: "Sent", width: "7rem", value: (r) => dateWords(r.created_at.toISOString()), cell: (r) => <span className="whitespace-nowrap">{dateWords(r.created_at.toISOString())}</span> },
    { key: "seen", label: "State", status: true, width: "8rem", keep: true, value: (r) => STANDS[r.seen][1], cell: (r) => <Stands seen={r.seen} /> },
  ];

  return (
    <Screen stage="To the team" icon="checklist" title="All reports" purpose="Every bug, change and feature request from staff, in the order they came in. Bugs are looked at by themselves; a change or a feature waits for a founder to say Do it.">
      <ReportTabs />
      <FilterBar
        action="/setup/reports"
        filters={[]}
        segments={[
          { name: "state", label: "State", all: { value: "open", label: "Open", count: all.filter((r) => SHOWS.open.includes(r.seen)).length }, options: (Object.keys(STANDS) as Seen[]).map((s) => ({ value: s, label: STANDS[s][1][0].toUpperCase() + STANDS[s][1].slice(1), count: all.filter((r) => r.seen === s).length })), value: state },
          { name: "kind", label: "Type", all: { value: "", label: "All types", count: inState.length }, options: kinds.map((k) => ({ value: k, label: kindName(k), count: inState.filter((r) => r.kind === k).length })), value: kind ?? "" },
        ]}
      />
      <Section title="Reports" count={rows.length} why="Oldest first. A report written on the practice site joins the list within the hour." label="Reports">
        {rows.length ? (
          <DataTable
            label="Reports from staff"
            columns={cols}
            rows={rows}
            rowKey={(r) => r.id}
            limit={rows.length}
            wide
            extras={{ attrs: (r) => ({ "data-report": r.seen, "data-ticket": String(r.number ?? "") }) }}
            actionsWidth="11rem"
            actions={
              decides
                ? (r) => (
                    <form action={decide} className="flex flex-wrap gap-[var(--space-1)]">
                      <input type="hidden" name="id" value={r.id} />
                      {NEXT[r.seen].map(([seen, words], i) => (
                        <button key={seen} type="submit" name="seen" value={seen} className={`btn ${i ? "tertiary" : "secondary"}`} aria-label={`${words}: ticket ${r.number ?? ""}`}>
                          {words}
                        </button>
                      ))}
                    </form>
                  )
                : undefined
            }
          />
        ) : (
          <EmptyState>{all.length ? "Nothing here. Choose another state or type." : "No reports yet. Anyone can send one from Report a problem at the top of every page."}</EmptyState>
        )}
      </Section>
    </Screen>
  );
}
