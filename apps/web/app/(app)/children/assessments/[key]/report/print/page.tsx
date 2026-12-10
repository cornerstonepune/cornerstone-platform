import { notFound } from "next/navigation";
import { Screen } from "@/components/app-frame";
import { PrintButton } from "@/components/print-button";
import { requireStaff } from "@/lib/auth";
import { deadline } from "@/lib/deadline";
import { assessmentHref } from "@/lib/assessment-ui";
import { loadReport } from "@/lib/queries-assessment-report";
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
          <ChildReport keyOf={key} copy={c} title={report.title} />
        </section>
      ))}
      </div>
    </Screen>
  );
}
