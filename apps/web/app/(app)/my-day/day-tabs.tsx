import { SectionTabs } from "@/components/section-tabs";

// My day's one row of tabs (ADR 0213, P6/P7; words from ADR 0263): Today (the one scroll in the order of the day, the default), your jobs
// in full, what waits on you, and your notes. The lit tab says which view it is.
// `onMe`: Work is open to the person (ADR 0260): "My jobs" (was On me) with what is late or due today.
// `notesOpen`: false where the Notes page would not open for the person (no voice class, no note of hers): no tab.
export function DayTabs({ waiting, notes, show, onMe, notesOpen = true }: { waiting?: number; notes?: number; show?: "lessons" | "work" | "onme"; onMe?: { count: number }; notesOpen?: boolean }) {
  return (
    <SectionTabs
      part="day"
      label="My day"
      keep={["day"]}
      current={show === "work" ? "/my-day?show=work" : show === "onme" ? "/my-day?show=onme" : show === "lessons" ? "/my-day" : undefined}
      tabs={[
        { href: "/my-day", label: "Today", icon: "today", also: ["/period"] },
        ...(onMe ? [{ href: "/my-day?show=onme", label: "My jobs", icon: "checklist", count: onMe.count, figure: "day.jobs" } as const] : []),
        { href: "/my-day?show=work", label: "Waiting on you", icon: "late", count: waiting, figure: "day.waiting" },
        ...(notesOpen ? [{ href: "/notes", label: "Notes", icon: "note", count: notes, figure: "day.notes" } as const] : []),
      ]}
    />
  );
}
