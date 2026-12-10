import type { ReactNode } from "react";
import { AssessmentTabs } from "@/components/assessment-tabs";

// Home assessments is a part of Assessments (its menu line): the part's row of tabs on every page under /make.
export default function MakeLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AssessmentTabs />
      {children}
    </>
  );
}
