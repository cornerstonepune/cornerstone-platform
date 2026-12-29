import type { ReactNode } from "react";
import { LineTabs } from "@/components/line-tabs";

/** A page of School setup's Staff: People (ADR 0321). Each page checks who is asking on its own. */
export default function StaffLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <LineTabs line="staff" />
      {children}
    </>
  );
}
