import { SectionTabs } from "@/components/section-tabs";

// My day's one row of tabs (ADR 0213, P6/P7): the day's lessons, what waits on you, and your notes are three views of one page,
// each one table, never stacked. The page is titled My day as its menu line is; the lit tab says which view it is.
export function DayTabs({ waiting, notes, show }: { waiting?: number; notes?: number; show?: "lessons" | "work" }) {
  return (
    <SectionTabs
      part="day"
      label="My day"
      keep={["day"]}
      current={show === "work" ? "/my-day?show=work" : show === "lessons" ? "/my-day" : undefined}
      tabs={[
        { href: "/my-day", label: "Lessons", also: ["/period"] },
        { href: "/my-day?show=work", label: "Waiting on you", count: waiting },
        { href: "/notes", label: "Notes", count: notes },
      ]}
    />
  );
}
