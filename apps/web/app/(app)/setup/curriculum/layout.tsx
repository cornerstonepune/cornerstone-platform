import type { ReactNode } from "react";
import { CurriculumTabs } from "@/components/curriculum-tabs";

// Curriculum is one place: its tabs (components/curriculum-tabs.tsx) on every page under it, and on its Questions (/library).
export default function CurriculumLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <CurriculumTabs />
      {children}
    </>
  );
}
