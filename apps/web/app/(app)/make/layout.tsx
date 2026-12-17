import type { ReactNode } from "react";

// Home assessments is reached from Make an assessment (ADR 0249: Assessments has no tabs; a home assessment is a type of paper).
export default function MakeLayout({ children }: { children: ReactNode }) {
  return children;
}
