import type { ReactNode } from "react";
import { LineTabs } from "@/components/line-tabs";
import { SectionTabs } from "@/components/section-tabs";
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import { mayFinance } from "./data";

/** The founders' finance pages share one row of tabs, under the Money line's (ADR 0293), the ones opened every month first and the switches last;
 *  anyone else sees only each page's own refusal. */
export default async function FinanceLayout({ children }: { children: ReactNode }) {
  await requireStaff();
  const mine = (await requireRight("finance")) && (await mayFinance());
  return (
    <>
      {mine ? (
        <>
          <LineTabs line="fees" />
          <div className="px-[var(--space-3)] pt-[var(--space-2)] md:px-[var(--space-4)] print:hidden">
            <SectionTabs
              part="finance"
              label="Finance"
              tabs={[
                { href: "/setup/finance/pay", label: "Salaries and pay" },
                { href: "/setup/finance/bills", label: "Bills and rent" },
                { href: "/setup/finance/profit", label: "Profit and loss" },
                { href: "/setup/finance/books", label: "Money by business" },
                { href: "/setup/finance/gst", label: "GST invoices" },
                { href: "/setup/finance/tally", label: "Tally files" },
                { href: "/setup/finance", label: "Setup" },
              ]}
            />
          </div>
        </>
      ) : null}
      {children}
    </>
  );
}
