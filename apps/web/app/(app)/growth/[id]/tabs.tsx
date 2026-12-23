import Link from "@/components/link";
import { Tip } from "@/components/tip";

// The child's page has four tabs (console by role, B3; Nimish OK'd the map 19 Dec 2026): Overview answers "how is this child?", Learning
// holds the papers, the next checks and the objective map (one question: what has the child done and what comes next), Notes are what
// adults saw, Reports holds the report card and the parent report as the parent will read it. Two of them have parts, shown as a small
// segmented row under the tabs. What used to be tabs and is not one now still has its address: To check is a banner on every tab,
// Attendance is the chip in the header, Grade and class is the header's Edit, the home assessment is the header's action. Care and emergency
// is in the header too (ADR 0291): what a child must not eat and who to ring is one press from any tab.
export const CHILD_TABS = [
  ["overview", "Overview"],
  ["learning", "Learning"],
  ["notes", "Notes"],
  ["reports", "Reports"],
] as const;
type Top = (typeof CHILD_TABS)[number][0];

/** The parts of a tab, each with the view key it opens; the first is where the tab opens. */
const PARTS: Partial<Record<Top, readonly (readonly [ChildView, string])[]>> = {
  learning: [
    ["papers", "Papers"],
    ["checks", "Next checks"],
    ["map", "Objective map"],
  ],
  reports: [
    ["report", "Report card"],
    ["parent", "Parent report"],
  ],
};

/** Every view of the child's page: the four tabs, their parts, and the views reached from the header or the banner. */
export type ChildView = "overview" | "notes" | "papers" | "checks" | "map" | "report" | "parent" | "tocheck" | "attendance" | "class" | "home" | "care";
const OWN_PAGE = new Set<ChildView>(["map", "report", "parent"]);
const ON_PAGE = new Set<ChildView>(["overview", "notes", "papers", "checks", "tocheck", "attendance", "class", "home", "care"]);

/** The view an address asks for: `?tab=learning` opens Learning's first part; the old keys still open their view. */
export const childTab = (t: string | undefined): ChildView => {
  if (t === "learning") return "papers";
  return t && ON_PAGE.has(t as ChildView) ? (t as ChildView) : "overview";
};

const topOf = (v: ChildView): Top | null => {
  if (v === "overview" || v === "notes") return v;
  for (const [top, parts] of Object.entries(PARTS)) if (parts!.some(([k]) => k === v)) return top as Top;
  return null; // to check, attendance, grade and class, care, the home assessment: reached from the header or the banner, no tab lit
};

export const viewHref = (id: string, v: ChildView) =>
  OWN_PAGE.has(v) ? `/growth/${id}/${v}` : v === "overview" ? `/growth/${id}` : `/growth/${id}?tab=${v}`;
const topHref = (id: string, t: Top) => viewHref(id, t === "learning" ? "papers" : t === "reports" ? "report" : t);

/** `counts`: a number on a part (papers on file, checks to make). `says`: a state in a word on a part ("to approve"); its tab says it too. */
export function ChildTabs({
  id,
  current,
  counts = {},
  says = {},
}: {
  id: string;
  current: ChildView;
  counts?: Partial<Record<ChildView, number>>;
  says?: Partial<Record<ChildView, string>>;
}) {
  const top = topOf(current);
  const parts = top ? PARTS[top] : undefined;
  // a tab says what one of its parts says, so the state shows from any tab (the parent report waiting to be approved)
  const tabSays = (t: Top) => (PARTS[t] ?? []).map(([k]) => says[k]).find(Boolean);
  return (
    <div className="grid gap-[var(--space-2)]">
      <nav aria-label="Parts of the child's page" className="b-tabs max-md:gap-0 max-md:[&>.b-tab]:px-[var(--space-2)]" data-child-tabs>
        {CHILD_TABS.map(([k, label]) => (
          <Link key={k} href={topHref(id, k)} className="b-tab" aria-current={k === top ? (k === current ? "page" : "true") : undefined} data-tab={k}>
            {label}
            {tabSays(k) ? (
              // on a phone the four tabs fit only without it; the part row under Reports says it there
              <span className="b-count max-md:hidden" data-says="">
                {tabSays(k)}
              </span>
            ) : null}
          </Link>
        ))}
      </nav>
      {parts ? (
        <nav
          aria-label={top === "learning" ? "Parts of Learning" : "Parts of Reports"}
          className="b-seg w-fit max-md:[&>a]:min-h-[var(--tap)]"
          data-segments=""
          data-child-parts
        >
          {parts.map(([k, label]) => (
            <Link key={k} href={viewHref(id, k)} aria-current={k === current ? "page" : undefined} data-part={k}>
              {label}
              {counts[k] ? <b>{counts[k]}</b> : null}
              {says[k] ? <span data-says="">· {says[k]}</span> : null}
            </Link>
          ))}
        </nav>
      ) : null}
    </div>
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
