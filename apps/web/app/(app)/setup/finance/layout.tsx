import type { ReactNode } from "react";
import { LineTabs } from "@/components/line-tabs";
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import { mayFinance } from "./data";

/** The founders' finance pages stand under the Money line's tabs (ADR 0322), each in the tab it is about; Finance setup is School setup's and has none.
 *  Anyone else sees only each page's own refusal. */
export default async function FinanceLayout({ children }: { children: ReactNode }) {
  await requireStaff();
  const mine = (await requireRight("finance")) && (await mayFinance());
  return (
    <>
      {mine ? <LineTabs line="fees" only /> : null}
      {children}
    </>
  );
}
