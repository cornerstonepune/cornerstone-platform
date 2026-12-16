import Link from "@/components/link";
import { Tip } from "@/components/tip";

// The child's page is one page with tabs (ADR 0213, B3). Nimish, 10 Dec: the page went "on and on"; it is now a flow: the header (who, how
// they are coming, the home assessment as its action), then these tabs, Learning first. The maths map, the report card and the parent report
// keep their own addresses but sit in the row; a tab may say its state in a word ("to approve").
export const CHILD_TABS = [
  ["overview", "Learning"],
  ["tocheck", "To check"],
  ["checks", "Next checks"],
  ["papers", "Papers"],
  ["attendance", "Attendance"],
  ["notes", "Observations"],
  ["class", "Grade and class"],
  ["map", "Objective map"],
  ["report", "Report card"],
  ["parent", "Parent report"],
] as const;
export type ChildTab = (typeof CHILD_TABS)[number][0] | "home";
const OWN_PAGE = new Set<ChildTab>(["map", "report", "parent"]);
const ON_PAGE = new Set<string>([...CHILD_TABS.map(([k]) => k), "home"]);

export const childTab = (t: string | undefined): ChildTab => (t && ON_PAGE.has(t) && !OWN_PAGE.has(t as ChildTab) ? (t as ChildTab) : "overview");

export function ChildTabs({ id, current, counts = {}, says = {} }: { id: string; current: ChildTab; counts?: Partial<Record<ChildTab, number>>; says?: Partial<Record<ChildTab, string>> }) {
  return (
    // ten tabs fit one row at 1440 (live, 10 Dec: the row ran 202 px past the screen): tighter tab padding, and the words of the states sit
    // beside the count strip on Learning, where those words are shown
    <nav aria-label="Parts of the child's page" className="b-tabs gap-0 [&>.b-tab]:px-[var(--space-2)]" data-child-tabs>
      {CHILD_TABS.filter(([k]) => k !== "tocheck" || counts.tocheck).map(([k, label]) => (
        <Link key={k} href={OWN_PAGE.has(k) ? `/growth/${id}/${k}` : k === "overview" ? `/growth/${id}` : `/growth/${id}?tab=${k}`} className="b-tab" aria-current={k === current ? "page" : undefined} data-tab={k}>
          {label}
          {counts[k] ? <span className="b-count">{counts[k]}</span> : null}
          {says[k] ? <span className="b-count" data-says="">{says[k]}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

/** What the state words mean, beside the count strip that shows them. */
export function StateWords() {
  return (
    <span className="inline-flex items-center gap-1 self-center whitespace-nowrap text-[length:var(--text-secondary)] text-[var(--ink-muted)]">
      The words
      <Tip term="secure, practising, sign off">
        Secure: right on the skill again and again. Practising: right sometimes. Needs help: mostly not yet. Sign off: an educator confirms the
        marked answers, and only then do they count.
      </Tip>
    </span>
  );
}
