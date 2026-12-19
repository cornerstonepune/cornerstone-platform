"use client";

import { SectionTabs } from "@/components/section-tabs";
import { Suspense, use } from "react";
import { useWalk } from "./walk";

// Messages (ADR 0265, console-by-role map B5, 19 Dec 2026): all talking in one row of tabs, Parents · Staff · Notices, drawn on
// /children/parents, /work/chat and /notices. A tab shows only to a person whose menu holds its page (lib/menu.ts, wherever the menu
// puts it: the Parents line before the Messages line, the Messages line after). One tab alone is no row, unless it is Parents: its count
// is what an educator looks for (ADR 0236).
const TABS = [
  { href: "/children/parents", label: "Parents" },
  { href: "/work/chat", label: "Staff" },
  { href: "/notices", label: "Notices" },
] as const;

/** The Messages pages this person's menu holds, in tab order (pure over the walk's sections; /messages reads the same order). */
export function heldTabs(hrefs: ReadonlySet<string>) {
  return TABS.filter((t) => hrefs.has(t.href));
}

export function MessagesTabs() {
  // the tabs draw at once; the Parents tab's count joins them when it arrives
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
  const held = new Set(useWalk().sections.flatMap((s) => s.pages.map((p) => p.href)));
  const tabs = heldTabs(held).map((t) => ({ href: t.href, label: t.label, count: t.href === "/children/parents" ? waiting : undefined, also: t.href === "/children/parents" ? ["/children/parents/dashboard"] : undefined }));
  if (!tabs.length || (tabs.length === 1 && tabs[0].href !== "/children/parents")) return null;
  return (
    <div className="px-[var(--space-3)] pt-[var(--space-2)] md:px-[var(--space-4)]">
      <SectionTabs part="messages" label="Messages" tabs={tabs} />
    </div>
  );
}
