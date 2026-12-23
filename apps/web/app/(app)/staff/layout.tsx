import type { ReactNode } from "react";
import { LineTabs } from "@/components/line-tabs";

/** Leave and cover, and 1:1s: pages of the menu's Staff line for whoever keeps the staff records, and each person's own (no tabs) for everyone else (ADR 0293). Each page checks who is asking on its own. */
export default function OwnStaffLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <LineTabs line="staff" />
      {children}
    </>
  );
}
