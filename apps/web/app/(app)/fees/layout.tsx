import type { ReactNode } from "react";
import { SectionTabs } from "@/components/section-tabs";

// Fees: one row of tabs on every page under it (ADR 0213), so the desk's own pages are never a row of buttons on the families list.
// Each page checks who is asking on its own; the print page of a receipt has no tabs.
const TABS = [
  { href: "/fees", label: "Fee list" }, // not "Families": that is the menu line /setup/families (10 Dec 2026: one name, one page)
  { href: "/fees/bank", label: "Bank tally" },
  { href: "/fees/upload", label: "Upload payments" },
  { href: "/fees/care", label: "Daycare and clubs" },
  { href: "/fees/transport", label: "Transport" }, // routes and the children on them (ADR 0272)
] as const;

export default function FeesLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="px-[var(--space-3)] pt-[var(--space-2)] md:px-[var(--space-4)]">
        <SectionTabs part="fees" label="Fees" tabs={TABS} keep={["year"]} hide="/fees/receipts/print" />
      </div>
      {children}
    </>
  );
}
