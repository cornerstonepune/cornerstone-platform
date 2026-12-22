"use client";

import { SectionTabs } from "@/components/section-tabs";

// Inside Parents › Notices (ADR 0258): writing and sending notices, and the templates of every message the system sends.
export function NoticesTabs() {
  return (
    <div className="mb-[var(--space-2)]">
      <SectionTabs
        part="notice"
        label="Notices"
        tabs={[
          { href: "/notices", label: "Write and send", icon: "notices" },
          { href: "/notices/templates", label: "Message templates", icon: "correct" },
        ]}
      />
    </div>
  );
}
