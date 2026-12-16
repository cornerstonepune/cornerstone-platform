import { notFound } from "next/navigation";
import { Screen } from "@/components/app-frame";
import { PrintButton } from "@/components/print-button";
import { requireStaff } from "@/lib/auth";
import { deadline } from "@/lib/deadline";
import { assessmentHref } from "@/lib/assessment-ui";
import { loadReport } from "@/lib/queries-assessment-report";
import { signedNotes } from "@/lib/assessment-note";
import { staffList } from "@/lib/queries";
import { schoolZone } from "@/lib/school-clock";
import { ChildReport } from "../child-report";
import { needRight } from "@/lib/rights";

const safeDecode = (v: string) => {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
};

// Every signed-off child's report in one file, a page each, in Sr. No. order (ADR 0181); printed, never exported.
export default async function PrintEveryChild({ params }: { params: Promise<{ key: string }> }) {
  await needRight("assessments");
  const me = await requireStaff();
  const key = safeDecode((await params).key);
  const report = await deadline(loadReport(key, me));
  if (!report) notFound();
  const done = report.copies.filter((c) => c.settled);
  // only signed words go on paper: each child's newest signed note, as the parent's own door reads it (ADR 0196)
  const [signed, staff, zone] = await Promise.all([
    deadline(signedNotes(key, done.flatMap((c) => (c.childId ? [c.childId] : [])))),
    deadline(staffList()),
    schoolZone(),
  ]);
  const noteOf = (child: string | null) => {
    const n = child ? (signed.get(child) ?? null) : null;
    return { signed: n, signer: n ? (staff.find((s) => s.email === n.by)?.name ?? null) : null, zone };
  };
  return (
    <Screen
      stage={`Report · ${report.title}`}
      title="Every child's report"
      purpose="One boxed page a child, in Sr. No. order: each child starts on a new A4 page when printed."
      next={{ href: `${assessmentHref(key)}/report`, label: "Class report" }}
      action={<PrintButton label="Print every child" />}
    >
      <style>{"@page { size: A4 portrait; margin: 10mm; }"}</style>
      {done.length === 0 ? <p>No paper is signed off yet.</p> : null}
      <div className="grid gap-[var(--space-5)]">
      {done.map((c) => (
        <section key={c.roll} data-child-report={c.roll} aria-label={`Sr. No. ${c.roll}${c.name ? ` · ${c.name}` : ""}`}>
          <ChildReport keyOf={key} copy={c} title={report.title} note={noteOf(c.childId)} />
        </section>
      ))}
      </div>
    </Screen>
  );
}
