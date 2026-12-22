import { SectionTabs } from "@/components/section-tabs";

/** The two pages of reports, for whoever holds School setup (ADR 0289): the form with their own, and every report. */
export function ReportTabs() {
  return (
    <SectionTabs
      part="reports"
      label="Reports"
      tabs={[
        { href: "/feedback", label: "Report something", icon: "act-make" },
        { href: "/setup/reports", label: "All reports", icon: "checklist" },
      ]}
    />
  );
}
