import type { ReactNode } from "react";
import { LineTabs } from "@/components/line-tabs";

// Fees: the Money line's one row of tabs (ADR 0293), or, on daycare, clubs and the bus, their own line's (ADR 0321), so the desk's own pages are never a row of buttons on the families list (ADR 0213). Uploading a
// sheet of payments is the Fee list's own button. Each page checks who is asking on its own; the print page of a receipt has no tabs.
export default function FeesLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <LineTabs line="fees" keep={["year"]} hide={["/fees/receipts/print", "/fees/care", "/fees/transport"]} />
      {children}
    </>
  );
}
