import { SectionTabs } from "@/components/section-tabs";

// Assessments' one row of tabs (ADR 0213, P6/P7): its menu line holds the papers, Home assessments, uploading and every question.
// A page under it is titled Assessments, as the menu is; the lit tab names the view.
export const ASSESSMENT_TABS = [
  { href: "/children/assessments", label: "Papers" },
  { href: "/make", label: "Home assessments" },
  { href: "/children/assessments/upload", label: "Upload papers" },
  { href: "/library", label: "Every question" },
] as const;

export function AssessmentTabs() {
  return (
    <div className="px-[var(--space-3)] pt-[var(--space-2)] md:px-[var(--space-4)]">
      <SectionTabs part="assessments" label="Assessments" tabs={ASSESSMENT_TABS} />
    </div>
  );
}
