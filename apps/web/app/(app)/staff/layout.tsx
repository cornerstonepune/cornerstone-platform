import type { ReactNode } from "react";
import { LineTabs } from "@/components/line-tabs";

/** 1:1s: a page of School setup's Staff for whoever keeps the staff records, and each person's own (no tabs) for everyone else. Leave and cover draws
 *  Attendance's tabs itself (ADR 0321). Each page checks who is asking on its own. */
export default function OwnStaffLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <LineTabs line="staff" hide="/staff/leave" />
      {children}
    </>
  );
}
