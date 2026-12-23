import type { ReactNode } from "react";
import { LineTabs } from "@/components/line-tabs";

/** A page of the menu's Staff line: Roles and access (ADR 0293). Each page checks who is asking on its own. */
export default function RolesLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <LineTabs line="staff" />
      {children}
    </>
  );
}
