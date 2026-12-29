import type { ReactNode } from "react";
import { LineTabs } from "@/components/line-tabs";
import { SectionTabs } from "@/components/section-tabs";
import { requireStaff } from "@/lib/auth";
import { moneyAccess, tabsFor } from "@/lib/money-access";
import { requireRight } from "@/lib/rights";

// Claims, two ways in. A person's own claims are in their own menu, under these tabs. For a founder the claims to approve and to pay are pages of the Money
// line's Money out (ADR 0322), under its tabs and not a third row of these. Each page checks who is asking again on its own.
const MONEY_OUT = ["/money/approve", "/money/pay"];

export default async function MoneyLayout({ children }: { children: ReactNode }) {
  const me = await requireStaff();
  const [tabs, founder] = await Promise.all([moneyAccess(me).then(tabsFor), requireRight("finance")]);
  return (
    <>
      {founder ? <LineTabs line="fees" only /> : null}
      <div className="px-[var(--space-3)] pt-[var(--space-2)] empty:hidden md:px-[var(--space-4)]">
        <SectionTabs part="money" label="Claims" tabs={tabs.map((t) => (t.href === "/money" ? { ...t, also: ["/money/new", "/money/bill"] } : t))} hide={founder ? MONEY_OUT : undefined} />
      </div>
      {children}
    </>
  );
}
