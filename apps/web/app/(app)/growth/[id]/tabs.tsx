import Link from "@/components/link";
import { Tip } from "@/components/tip";

// The child's page is one page with tabs (ADR 0213, B3): the overview and each part of the child one tab, and the map, the report card
// and the parent report as tabs of the same row though they have their own addresses. Swap for the kit's SectionTabs once it lands.
export const CHILD_TABS = [
  ["overview", "Overview"],
  ["checks", "Next checks"],
  ["papers", "Papers"],
  ["notes", "Notes"],
  ["attendance", "Attendance"],
  ["class", "Grade and class"],
  ["map", "Maths map"],
  ["report", "Report card"],
  ["parent", "Parent report"],
] as const;
export type ChildTab = (typeof CHILD_TABS)[number][0];
const OWN_PAGE = new Set<ChildTab>(["map", "report", "parent"]);

export const childTab = (t: string | undefined): ChildTab => (CHILD_TABS.some(([k]) => k === t) && !OWN_PAGE.has(t as ChildTab) ? (t as ChildTab) : "overview");

export function ChildTabs({ id, current, counts = {} }: { id: string; current: ChildTab; counts?: Partial<Record<ChildTab, number>> }) {
  return (
    <nav aria-label="Parts of the child's page" className="b-tabs" data-child-tabs>
      {CHILD_TABS.map(([k, label]) => (
        <Link key={k} href={OWN_PAGE.has(k) ? `/growth/${id}/${k}` : k === "overview" ? `/growth/${id}` : `/growth/${id}?tab=${k}`} className="b-tab" aria-current={k === current ? "page" : undefined} data-tab={k}>
          {label}
          {counts[k] ? <span className="b-count">{counts[k]}</span> : null}
        </Link>
      ))}
      <span className="ml-auto inline-flex items-center gap-1 self-center whitespace-nowrap pl-3 text-[length:var(--text-secondary)] text-[var(--ink-muted)]">
        The words
        <Tip term="secure, practising, sign off">
          Secure: right on the skill again and again. Practising: right sometimes. Needs help: mostly not yet. Sign off: an educator confirms the
          marked answers, and only then do they count.
        </Tip>
      </span>
    </nav>
  );
}
