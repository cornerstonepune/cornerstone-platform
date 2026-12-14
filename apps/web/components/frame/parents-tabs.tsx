"use client";

import { SectionTabs } from "@/components/section-tabs";
import { useWalk } from "./walk";

// Parents (ADR 0216, Nimish 11 Dec 2026: "the menu has become too long"): Families, Parent tickets and Notices are one line of the rail and one
// row of tabs here, each tab only for a person whose menu holds its page (lib/menu.ts `railFor`). One tab or none: no row.
const NAMES: Record<string, string> = { "/setup/families": "Families", "/children/parents": "Tickets", "/children/parents/dashboard": "How we're doing", "/notices": "Notices" };

export function ParentsTabs() {
  const line = useWalk().sections.find((s) => s.key === "families" || s.also?.includes("families"));
  const tabs = (line?.pages ?? []).filter((p) => NAMES[p.href]).map((p) => ({ href: p.href, label: NAMES[p.href] }));
  if (tabs.length < 2) return null;
  return (
    <div className="px-[var(--space-3)] pt-[var(--space-2)] md:px-[var(--space-4)]">
      <SectionTabs part="parents" label="Parents" tabs={tabs} />
    </div>
  );
}
