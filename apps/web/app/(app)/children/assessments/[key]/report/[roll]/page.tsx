import { notFound } from "next/navigation";
import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { PrintButton } from "@/components/print-button";
import { requireStaff } from "@/lib/auth";
import { deadline } from "@/lib/deadline";
import { assessmentHref } from "@/lib/assessment-ui";
import { loadNote, runOf, signedNotes } from "@/lib/assessment-note";
import { loadReport } from "@/lib/queries-assessment-report";
import { staffList } from "@/lib/queries";
import { ChildReport } from "../child-report";
import { AssessmentNote, NoteSign } from "../note";
import { needRight } from "@/lib/rights";
import { schoolZone } from "@/lib/school-clock";

const safeDecode = (v: string) => {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
};

// One child's report on one assessment (ADR 0181, 0182, 0244): the summary, what the answers tell us (the educator reads, edits and signs the note
// for the parent inside it), then every question in one table.
export default async function ChildReportPage({ params, searchParams }: { params: Promise<{ key: string; roll: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  await needRight("assessments");
  const me = await requireStaff();
  const zone = await schoolZone();
  const raw = await params;
  const q = await searchParams;
  const key = safeDecode(raw.key);
  const report = await deadline(loadReport(key, me, { roll: safeDecode(raw.roll), child: q.child }));
  const copy = report?.copies[0];
  if (!report || !copy) notFound();
  const roll = copy.roll;
  // a note is the child's own, written from signed-off answers only
  // the engine's reads wait for the engine, not for the database: a slow engine leaves a sentence in the note's place, never the error page
  const [got, staff, run, signed] = copy.settled && copy.childId
    ? await Promise.all([loadNote(copy.childId, key), deadline(staffList()), runOf(q.writing), deadline(signedNotes(key, [copy.childId]))])
    : [null, [], null, new Map()];
  const mine = copy.childId ? (signed.get(copy.childId) ?? null) : null;
  const newest = got && typeof got !== "string" ? got.note : null;
  // the educator's workspace: the newest note, to read, edit and sign (or, signed, with its signature), inside part 2 of the report
  const workspace = got && copy.childId ? (
    <AssessmentNote
      got={got}
      name={copy.name || "The child"}
      child={copy.childId}
      keyOf={key}
      roll={roll}
      paper={copy.paper}
      run={run}
      error={q.error}
      zone={zone}
      approvedBy={newest?.approved_by ? (staff.find((s) => s.email === newest.approved_by)?.name ?? null) : null}
    />
  ) : null;
  // the one place a draft is signed: the foot of the report, once every question has been read
  const signBar = newest && copy.childId && !newest.approved_by && !newest.out_of_date ? (
    <NoteSign keyOf={key} child={copy.childId} roll={roll} note={newest.id} sha={newest.sha} name={copy.name || "the child"} />
  ) : null;
  return (
    <Screen
      stage={`Report · ${report.title}`}
      title={`Sr. No. ${roll}${copy.name ? ` · ${copy.name}` : ""}`}
      purpose="One child's paper: the summary, what the answers tell us, then every question with the likely mistake."
      next={{ href: `${assessmentHref(key)}/report`, label: "Class report" }}
      action={copy.settled ? <PrintButton /> : undefined}
    >
      <style>{"@page { size: A4 portrait; margin: 12mm; }"}</style>
      <p className="print:hidden"><Link href={`${assessmentHref(key)}/report`}>Class report</Link></p>
      <ChildReport
        copy={copy}
        title={report.title}
        note={{ signed: mine, signer: mine ? (staff.find((s) => s.email === mine.by)?.name ?? null) : null, zone, workspace, hasNote: !!newest, signBar }}
      />
    </Screen>
  );
}
