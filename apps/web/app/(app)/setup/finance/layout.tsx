import type { ReactNode } from "react";
import { SectionTabs } from "@/components/section-tabs";
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import { mayFinance } from "./data";

/** The founders' finance pages share one row of tabs; anyone else sees only each page's own refusal. */
export default async function FinanceLayout({ children }: { children: ReactNode }) {
  await requireStaff();
  const mine = (await requireRight("finance")) && (await mayFinance());
  return (
    <>
      {mine ? (
        <SectionTabs
          part="finance"
          label="Finance"
          tabs={[
            { href: "/setup/finance", label: "Setup", icon: "setup" },
            { href: "/setup/finance/books", label: "Money by business", icon: "money" },
            { href: "/setup/finance/bills", label: "Bills and rent", icon: "receipts" },
            { href: "/setup/finance/pay", label: "Salaries and pay", icon: "claims" },
            { href: "/setup/finance/gst", label: "GST invoices", icon: "form" },
            { href: "/setup/finance/profit", label: "Profit and loss", icon: "stock" },
            { href: "/setup/finance/tally", label: "Tally files", icon: "receipts" },
          ]}
        />
      ) : null}
      {children}
    </>
  );
}
