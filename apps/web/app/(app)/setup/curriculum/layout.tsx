import { Suspense, type ReactNode } from "react";
import { SectionTabs, type SectionTab } from "@/components/section-tabs";
import { requireStaff } from "@/lib/auth";
import { reviewCount, studioCount } from "@/lib/curriculum-tab-counts";
import { requireRight } from "@/lib/rights";

// Curriculum is one place (Nimish, 2026-12-10: "the curriculum page itself should have sub sections, and the builder should be a part of it"):
// one row of tabs on every page under it (ADR 0213), so the map, the Studio that builds a subject, what waits for a person, the signer's page,
// the skills and the full lists are parts of one page, never links scattered over it. The old addresses (?view=review, ?approve=1,
// ?view=appendix) stay and light their tab. Each page still checks who is asking on its own. What waits on the person (To review, the
// Studio's "waiting on you") streams in after the page: the tabs show at once, their numbers when they come.
const TABS: readonly SectionTab[] = [
  { href: "/setup/curriculum", label: "Map" },
  { href: "/setup/curriculum/studio", label: "Studio" },
  { href: "/setup/curriculum?view=review", label: "To review", also: ["/setup/curriculum?approve=1", "/setup/curriculum/check"] },
  { href: "/setup/curriculum/sign-off", label: "Sign-off" },
  { href: "/setup/curriculum/skills", label: "Skills and levels" },
  { href: "/setup/curriculum?view=appendix", label: "All lists" },
  { href: "/setup/curriculum/upload", label: "Upload" },
];

const row = (tabs: readonly SectionTab[]) => <SectionTabs part="curriculum" label="Curriculum" tabs={tabs} />;

async function Counted() {
  const me = await requireStaff();
  if (!(await requireRight("curriculum"))) return row(TABS);
  const [review, studio] = await Promise.all([reviewCount(me.email), studioCount(me.email)]);
  const count: Record<string, number | undefined> = { "/setup/curriculum?view=review": review, "/setup/curriculum/studio": studio };
  return row(TABS.map((t) => ({ ...t, count: count[t.href] })));
}

export default function CurriculumLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="px-[var(--space-3)] pt-[var(--space-2)] md:px-[var(--space-4)]">
        <Suspense fallback={row(TABS)}>
          <Counted />
        </Suspense>
      </div>
      {children}
    </>
  );
}
