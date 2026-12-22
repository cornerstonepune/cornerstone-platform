import { SectionTabs } from "@/components/section-tabs";

// Work's own pages (ADR 0260) as one row of tabs (ADR 0213): the rail's Events line opens only its first page, so without this row
// Playbooks and Duties had no link anywhere (tests/u13-route-walk.spec.ts). An event's and a task's page keep their own tabs instead.
const TABS = [
  { href: "/work", label: "Events", icon: "event" },
  { href: "/work/playbooks", label: "Playbooks", icon: "from-school" },
  { href: "/work/duties", label: "Duties", icon: "duty" },
] as const;

export function WorkTabs() {
  return <SectionTabs part="work" label="Work" tabs={TABS} />;
}
