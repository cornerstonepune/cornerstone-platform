import { notFound } from "next/navigation";
import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { PrintButton } from "@/components/print-button";
import { requireStaff } from "@/lib/auth";
import { deadline } from "@/lib/deadline";
import { assessmentHref } from "@/lib/assessment-ui";
import { loadReport } from "@/lib/queries-assessment-report";
import { ChildReport } from "../child-report";

const safeDecode = (v: string) => {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
};

// One child's report on one assessment (ADR 0181): every question with what they wrote, the right answer, the mark and the named mistake.
export default async function ChildReportPage({ params }: { params: Promise<{ key: string; roll: string }> }) {
  const me = await requireStaff();
  const raw = await params;
  const key = safeDecode(raw.key);
  const roll = safeDecode(raw.roll);
  const report = await deadline(loadReport(key, me, roll));
  const copy = report?.copies.find((c) => c.roll === roll);
  if (!report || !copy) notFound();
  return (
    <Screen
      stage={`Report · ${report.title}`}
      title={`Sr. No. ${roll}${copy.name ? ` · ${copy.name}` : ""}`}
      purpose="One child's paper of this assessment, question by question."
      next={{ href: `${assessmentHref(key)}/report`, label: "Class report" }}
      action={copy.settled ? <PrintButton /> : undefined}
    >
      <style>{"@page { size: A4 portrait; margin: 12mm; }"}</style>
      <p className="print:hidden"><Link href={`${assessmentHref(key)}/report`}>Class report</Link></p>
      <ChildReport keyOf={key} copy={copy} />
    </Screen>
  );
}
