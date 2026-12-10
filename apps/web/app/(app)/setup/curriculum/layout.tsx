import type { ReactNode } from "react";
import { SectionTabs } from "@/components/section-tabs";

// Curriculum is one place (Nimish, 2026-12-10: "the curriculum page itself should have sub sections, and the builder should be a part of it"):
// one row of tabs on every page under it (ADR 0213), so the map, the Studio that builds a subject, what waits for a person, the signer's page,
// the skills and the full lists are parts of one page, never links scattered over it. The old addresses (?view=review, ?approve=1,
// ?view=appendix) stay and light their tab. Each page still checks who is asking on its own.
const TABS = [
  { href: "/setup/curriculum", label: "Map" },
  { href: "/setup/curriculum/studio", label: "Studio" },
  { href: "/setup/curriculum?view=review", label: "To review", also: ["/setup/curriculum?approve=1", "/setup/curriculum/check"] },
  { href: "/setup/curriculum/sign-off", label: "Sign-off" },
  { href: "/setup/curriculum/skills", label: "Skills and levels" },
  { href: "/setup/curriculum?view=appendix", label: "All lists" },
] as const;

export default function CurriculumLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="px-[var(--space-3)] pt-[var(--space-2)] md:px-[var(--space-4)]">
        <SectionTabs part="curriculum" label="Curriculum" tabs={TABS} />
      </div>
      {children}
    </>
  );
}
