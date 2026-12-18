import { SectionTabs } from "@/components/section-tabs";

// My day's one row of tabs (ADR 0213, P6/P7): the day's lessons, what waits on you, and your notes are three views of one page,
// each one table, never stacked. The page is titled My day as its menu line is; the lit tab says which view it is.
// `onMe`: Work is open to the person (ADR 0260): "On me" comes first, with what is late or due today. `lessonsHref` is Lessons' own address once On me is the
// page's default (a bare /my-day then opens On me).
export function DayTabs({ waiting, notes, show, onMe }: { waiting?: number; notes?: number; show?: "lessons" | "work" | "onme"; onMe?: { count: number; isDefault: boolean } }) {
  return (
    <SectionTabs
      part="day"
      label="My day"
      keep={["day"]}
      current={show === "work" ? "/my-day?show=work" : show === "onme" ? "/my-day?show=onme" : show === "lessons" ? (onMe?.isDefault ? "/my-day?show=lessons" : "/my-day") : undefined}
      tabs={[
        ...(onMe ? [{ href: "/my-day?show=onme", label: "On me", count: onMe.count }] : []),
        { href: onMe?.isDefault ? "/my-day?show=lessons" : "/my-day", label: "Lessons", also: ["/period"] },
        { href: "/my-day?show=work", label: "Waiting on you", count: waiting },
        { href: "/notes", label: "Notes", count: notes },
      ]}
    />
  );
}
