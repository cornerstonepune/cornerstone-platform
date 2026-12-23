import { SectionTabs } from "@/components/section-tabs";
import { currentStaff } from "@/lib/auth";
import { tabsOf } from "@/lib/menu";
import { namesMayShow } from "@/lib/queries-coordinator";
import { myRights } from "@/lib/rights";

/** The one row of tabs on every page of the menu's Money and Staff lines (ADR 0293): the pages of the line the person holds, in the menu's own order
 *  (lib/menu.ts), wherever each page's address sits. Drawn only for a person whose menu has the line, and only when there is more than one to choose. */
export async function LineTabs({ line, keep, hide }: { line: "fees" | "staff"; keep?: readonly string[]; hide?: string }) {
  if (!(await currentStaff())) return null;
  const [rights, office] = await Promise.all([myRights(), namesMayShow()]);
  // a page that is also each person's own (Leave, 1:1s) shows no office tabs to a person who keeps no staff records
  if (!office || (line === "staff" && !rights.includes("families"))) return null;
  const tabs = tabsOf(line, rights).map(({ href, label, also }) => ({ href, label, also }));
  if (tabs.length < 2) return null;
  return (
    <div className="px-[var(--space-3)] pt-[var(--space-2)] md:px-[var(--space-4)] print:hidden">
      <SectionTabs part={line} label={line === "fees" ? "Money" : "Staff"} tabs={tabs} keep={keep} hide={hide} />
    </div>
  );
}
