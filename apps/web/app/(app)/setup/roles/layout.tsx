import type { ReactNode } from "react";
import { LineTabs } from "@/components/line-tabs";

/** A page of School setup's Staff: Roles and access (ADR 0321). Each page checks who is asking on its own. */
export default function RolesLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <LineTabs line="staff" />
      {children}
    </>
  );
}
