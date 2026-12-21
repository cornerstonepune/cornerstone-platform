import { SectionTabs, type SectionTab } from "@/components/section-tabs";
import { ActionLink } from "@/components/ui/action";
import { requireStaff } from "@/lib/auth";
import { reviewCount, studioCount } from "@/lib/curriculum-tab-counts";
import { requireRight } from "@/lib/rights";
import { Suspense } from "react";

// Curriculum is one place (Nimish, 2026-12-10: "the curriculum page itself should have sub sections, and the builder should be a part of it"),
// and three tabs (Nimish, 13 Dec 2026: "you tell me what should be the proper sub menu of curriculum"; "skills and levels - what do we want
// the user to do here?"): the Map, which follows a subject down its chain and is where everything is found; Sign-off, the one queue of what
// waits for a person (the signer's page, and To review: offers, questions, lessons, skills to approve); the Studio, which builds a subject
// (its Upload too). The old addresses stay and light their tab: To review, Check this week and Skills to approve light Sign-off; the full
// lists (?view=appendix) and Skills and levels are reached from the Map. Upload is a typed action at the row's end, not a tab.
// Each page still checks who is asking on its own. What waits on the person streams in after the page: the tabs show at once, their numbers when they come.
const TABS: readonly SectionTab[] = [
  { href: "/setup/curriculum", label: "Map" },
  { href: "/setup/curriculum/sign-off", label: "Sign-off", also: ["/setup/curriculum?view=review", "/setup/curriculum?approve=1", "/setup/curriculum/check"] },
  // what a class has not been taught yet, where a teacher says it is (Nimish, 17 Dec 2026, for Achal sir: "mark as taught" had no door
  // after the 13 Dec cut); My day's "Mark a topic taught" cards open here too
  { href: "/setup/curriculum/skills?status=notTaught", label: "Not taught yet", also: ["/setup/curriculum/skills"] },
  // what educators said after teaching each plan (ADR 0273; Nimish, 21 Dec 2026): the curriculum team's feedback loop
  { href: "/setup/curriculum/feedback", label: "How lessons went" },
  { href: "/setup/curriculum/studio", label: "Studio", also: ["/setup/curriculum/upload"] },
  // Every question lives in the curriculum (Nimish, 17 Dec 2026: "every question should go into curriculum ... within the curriculum
  // topics"; ADR 0249): the bank's questions, reached here and from each topic's counts on the Map (/library?set=...)
  { href: "/library", label: "Question bank", also: ["/setup/question-bank"] },
];
const UPLOAD = (
  <ActionLink kind="upload" small href="/setup/curriculum/upload">
    Upload
  </ActionLink>
);

const row = (tabs: readonly SectionTab[]) => <SectionTabs part="curriculum" label="Curriculum" tabs={tabs} extra={UPLOAD} />;

async function Counted() {
  const me = await requireStaff();
  if (!(await requireRight("curriculum"))) return row(TABS);
  const [review, studio] = await Promise.all([reviewCount(me.email), studioCount(me.email)]);
  const count: Record<string, number | undefined> = { "/setup/curriculum/sign-off": review, "/setup/curriculum/studio": studio };
  return row(TABS.map((t) => ({ ...t, count: count[t.href] })));
}

/** Curriculum's one row of tabs, its numbers streaming in after the page. `counts={false}` leaves the numbers out: the question bank
 *  (/library) already reads the whole bank four times, and the tabs' counts (offers, lessons, the Studio's builds) ran beside them on
 *  every open, which made the bank 4–15 s on live (17 Dec 2026). */
export function CurriculumTabs({ counts = true }: { counts?: boolean } = {}) {
  return (
    <div className="px-[var(--space-3)] pt-[var(--space-2)] md:px-[var(--space-4)]">
      {counts ? (
        <Suspense fallback={row(TABS)}>
          <Counted />
        </Suspense>
      ) : (
        row(TABS)
      )}
    </div>
  );
}
