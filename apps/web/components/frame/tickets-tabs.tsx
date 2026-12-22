"use client";

import { SectionTabs } from "@/components/section-tabs";

// Inside Parents › Tickets (ADR 0257, Nimish 18 Dec 2026: "tickets need not be a separate page; the performance should be within that"):
// the queue and its numbers are two views of one Tickets tab, so one row of Parents' tabs and this smaller row under it.
export function TicketsTabs() {
  return (
    <div className="mb-[var(--space-2)]">
      <SectionTabs
        part="tickets"
        label="Tickets"
        tabs={[
          { href: "/children/parents", label: "Queue", icon: "tickets" },
          { href: "/children/parents/dashboard", label: "How we're doing", icon: "rise" },
        ]}
      />
    </div>
  );
}
