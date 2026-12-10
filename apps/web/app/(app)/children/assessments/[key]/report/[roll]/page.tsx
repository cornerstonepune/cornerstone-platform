import { notFound } from "next/navigation";
import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { PrintButton } from "@/components/print-button";
import { requireStaff } from "@/lib/auth";
import { deadline } from "@/lib/deadline";
import { assessmentHref } from "@/lib/assessment-ui";
import { loadNote, runOf } from "@/lib/assessment-note";
import { loadReport } from "@/lib/queries-assessment-report";
import { staffList } from "@/lib/queries";
import { ChildReport } from "../child-report";
import { AssessmentNote } from "../note";
import { needRight } from "@/lib/rights";
import { schoolZone } from "@/lib/school-clock";

const safeDecode = (v: string) => {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
};

// One child's report on one assessment (ADR 0181, 0182): the note for the parent first, then every question with what they wrote, the right answer, the mark and the named mistake.
export default async function ChildReportPage({ params, searchParams }: { params: Promise<{ key: string; roll: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  await needRight("assessments");
  const me = await requireStaff();
  const zone = await schoolZone();
  const raw = await params;
  const q = await searchParams;
  const key = safeDecode(raw.key);
  const roll = safeDecode(raw.roll);
  const report = await deadline(loadReport(key, me, roll));
  const copy = report?.copies.find((c) => c.roll === roll);
  if (!report || !copy) notFound();
  // a note is the child's own, written from signed-off answers only
  // the engine's reads wait for the engine, not for the database: a slow engine leaves a sentence in the note's place, never the error page
  const [got, staff, run] = copy.settled && copy.childId
    ? await Promise.all([loadNote(copy.childId, key), deadline(staffList()), runOf(q.writing)])
    : [null, [], null];
  return (
    <Screen
      stage={`Report · ${report.title}`}
      title={`Sr. No. ${roll}${copy.name ? ` · ${copy.name}` : ""}`}
      purpose="One child's paper of this assessment: the note for the parent, then question by question."
      next={{ href: `${assessmentHref(key)}/report`, label: "Class report" }}
      action={copy.settled ? <PrintButton /> : undefined}
    >
      <style>{"@page { size: A4 portrait; margin: 12mm; }"}</style>
      <p className="print:hidden"><Link href={`${assessmentHref(key)}/report`}>Class report</Link></p>
      <div className="grid gap-[var(--space-3)]">
        {got && copy.childId ? (
          <div className="print:hidden">
            <AssessmentNote
              got={got}
              name={copy.name || "The child"}
              child={copy.childId}
              keyOf={key}
              roll={roll}
              run={run}
              error={q.error}
              zone={zone}
              approvedBy={typeof got !== "string" && got.note?.approved_by ? (staff.find((s) => s.email === got.note!.approved_by)?.name ?? null) : null}
            />
          </div>
        ) : null}
        <ChildReport keyOf={key} copy={copy} title={report.title} />
      </div>
    </Screen>
  );
}
