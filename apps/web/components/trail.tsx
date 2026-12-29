"use client";

import { classSaid } from "@/lib/grade-said";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import Link from "@/components/link";
import { useWalk } from "./frame/walk";
import { Icon } from "@/lib/icons";
import { RAIL_GROUPS, inSetup } from "@/lib/menu";

// Where she is: two fixed levels, the section and then the thing (docs/frontend/SPEC.md §3), plus the browser's Back. The section is
// the one lit in the menu, so the walk's own; it links to its first page. The thing is the page itself. Nothing deeper: a deeper
// path is the Back button's. The section's other pages are reached from inside it (CP-66), so nothing folds here any more.
export function Trail({ thing, title }: { thing: ReactNode; /** the plain words of `thing`, to compare with the section's label */ title?: string }) {
  const { sections, lit } = useWalk();
  const path = usePathname() ?? "";
  // School setup is not a line of the menu's groups but it is where its pages are reached from (ADR 0321)
  const door = sections.find((d) => d.key === lit) ?? (inSetup(path) && path !== "/setup" ? { label: "School setup", place: undefined, pages: [{ href: "/setup" }] } : undefined);
  // a top-level page is its own section: the trail names the menu's group instead ("Learning › Assessments"), never the
  // title twice (ADR 0213 P7: a breadcrumb on every page, so a page deep in the address, /children/assessments, still says where it is)
  const top = !!door && door.label === (title ?? thing);
  const group = top ? RAIL_GROUPS.find((g) => g.key === door.place)?.label : undefined;
  // a top-level page at the top of the address (/today, /fees) needs no trail: the menu says where it is, and the logo keeps its clear space
  if ((top || !door) && path.split("/").filter(Boolean).length < 2) return null;
  return (
    <div className="b-path mb-[var(--space-1)] items-center gap-[var(--space-2)] print:hidden">
    {/* back beside the path (ADR 0213, P7): the browser's own, where a non-technical educator looks for it. Forward went with ADR 0295: one more button on every page for what the browser has */}
    <span className="b-hist" data-block="HistoryNav">
      <button type="button" aria-label="Back" onClick={() => history.back()}>
        <Icon name="previous" size={16} />
      </button>
    </span>
    <nav aria-label="Where you are" data-trail className="min-w-0">
      <ol className="flex flex-nowrap items-center gap-[var(--space-1)]">
        {group ? (
          <li className="inline-flex shrink-0 items-center gap-[var(--space-1)]" data-trail-group>
            {group}
            <span aria-hidden="true">›</span>
          </li>
        ) : null}
        {door && !top ? (
          <li className="inline-flex shrink-0 items-center gap-[var(--space-1)]">
            <Link href={door.pages[0].href} data-trail-door>
              {door.label}
            </Link>
            <span aria-hidden="true">›</span>
          </li>
        ) : null}
        <li className="min-w-0">
          {/* a long title wraps rather than being cut (probe P13: no words hidden at a box edge); on a phone it takes two lines */}
          <span aria-current="page" className="block font-semibold text-[var(--ink)]">
            {typeof thing === "string" ? classSaid(thing) : thing}
          </span>
        </li>
      </ol>
    </nav>
    </div>
  );
}
