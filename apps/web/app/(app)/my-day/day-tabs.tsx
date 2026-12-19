import { SectionTabs } from "@/components/section-tabs";

// My day's one row of tabs (ADR 0213, P6/P7; words from ADR 0263): Today (the one scroll in the order of the day, the default), your jobs
// in full, what waits on you, and your notes. The lit tab says which view it is.
// `onMe`: Work is open to the person (ADR 0260): "My jobs" (was On me) with what is late or due today.
export function DayTabs({ waiting, notes, show, onMe }: { waiting?: number; notes?: number; show?: "lessons" | "work" | "onme"; onMe?: { count: number } }) {
  return (
    <SectionTabs
      part="day"
      label="My day"
      keep={["day"]}
      current={show === "work" ? "/my-day?show=work" : show === "onme" ? "/my-day?show=onme" : show === "lessons" ? "/my-day" : undefined}
      tabs={[
        { href: "/my-day", label: "Today", also: ["/period"] },
        ...(onMe ? [{ href: "/my-day?show=onme", label: "My jobs", count: onMe.count }] : []),
        { href: "/my-day?show=work", label: "Waiting on you", count: waiting },
        { href: "/notes", label: "Notes", count: notes },
      ]}
    />
  );
}
