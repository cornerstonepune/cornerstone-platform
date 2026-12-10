import type { ReactNode } from "react";
import { SectionTabs } from "@/components/section-tabs";
import { requireStaff } from "@/lib/auth";
import { stockCampuses } from "@/lib/stock-access";
import { STOCK_TABS } from "@/lib/stock-words";

// Stock: these tabs on every page under it, for a person who keeps a store. Each page checks who is asking again on its own.
export default async function StockLayout({ children }: { children: ReactNode }) {
  const me = await requireStaff();
  const kept = await stockCampuses(me.email);
  return (
    <>
      {kept?.length ? (
        <div className="px-[var(--space-3)] pt-[var(--space-2)] md:px-[var(--space-4)]">
          <SectionTabs part="stock" label="Stock" tabs={STOCK_TABS} keep={["campus"]} />
        </div>
      ) : null}
      {children}
    </>
  );
}
