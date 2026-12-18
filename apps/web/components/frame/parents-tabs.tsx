"use client";

import { SectionTabs } from "@/components/section-tabs";
import { Suspense, use } from "react";
import { useWalk } from "./walk";

// Parents (ADR 0216, Nimish 11 Dec 2026: "the menu has become too long"): Families, Parent tickets and Notices are one line of the rail and one
// row of tabs here, each tab only for a person whose menu holds its page (lib/menu.ts `railFor`). One tab or none: no row.
// Nimish, 18 Dec 2026 (ADR 0257): How we're doing sits inside Tickets (its own tabs, tickets-tabs.tsx), and Messages is part of Notices.
const NAMES: Record<string, string> = { "/setup/families": "Families", "/children/parents": "Tickets", "/notices": "Notices" };

export function ParentsTabs() {
  // the tabs draw at once; the Tickets tab's count joins them when it arrives
  return (
    <Suspense fallback={<Tabs waiting={0} />}>
      <Counted />
    </Suspense>
  );
}

function Counted() {
  return <Tabs waiting={use(useWalk().tickets).n} />;
}

function Tabs({ waiting }: { waiting: number }) {
  const line = useWalk().sections.find((s) => s.key === "families" || s.also?.includes("families"));
  // what waits on the person shows on the Tickets tab (ADR 0236)
  const tabs = (line?.pages ?? []).filter((p) => NAMES[p.href]).map((p) => ({ href: p.href, label: NAMES[p.href], count: p.href === "/children/parents" ? waiting : undefined }));
  if (tabs.length < 2) return null;
  return (
    <div className="px-[var(--space-3)] pt-[var(--space-2)] md:px-[var(--space-4)]">
      <SectionTabs part="parents" label="Parents" tabs={tabs} />
    </div>
  );
}
