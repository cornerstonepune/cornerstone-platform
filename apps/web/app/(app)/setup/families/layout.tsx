import type { ReactNode } from "react";
import { ParentsTabs } from "@/components/frame/parents-tabs";

// One of Parents' tabs (ADR 0216): Families, Tickets and Notices share one row, as Fees' pages do. Each page checks who is asking on its own.
export default function ParentsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <ParentsTabs />
      {children}
    </>
  );
}
