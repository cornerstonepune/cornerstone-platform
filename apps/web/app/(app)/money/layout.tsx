import type { ReactNode } from "react";
import { LineTabs } from "@/components/line-tabs";
import { SectionTabs } from "@/components/section-tabs";
import { requireStaff } from "@/lib/auth";
import { moneyAccess, tabsFor } from "@/lib/money-access";
import { requireRight } from "@/lib/rights";

// Claims: these tabs on every page under it. For a founder, who approves and pays them, it is also the Claims tab of the Money line (ADR 0293);
// for everyone else it is their own claims, in their own menu. Each page checks who is asking again on its own.
export default async function MoneyLayout({ children }: { children: ReactNode }) {
  const me = await requireStaff();
  const [tabs, founder] = await Promise.all([moneyAccess(me).then(tabsFor), requireRight("finance")]);
  return (
    <>
      {founder ? <LineTabs line="fees" /> : null}
      <div className="px-[var(--space-3)] pt-[var(--space-2)] md:px-[var(--space-4)]">
        <SectionTabs part="money" label="Claims" tabs={tabs.map((t) => (t.href === "/money" ? { ...t, also: ["/money/new", "/money/bill"] } : t))} />
      </div>
      {children}
    </>
  );
}
