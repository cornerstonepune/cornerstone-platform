"use client";

import { classSaid } from "@/lib/grade-said";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import Link from "@/components/link";
import { Back } from "./back";
import { useWalk } from "./frame/walk";
import { inSetup } from "@/lib/menu";

// Where she is: two fixed levels, the section and then the thing (docs/frontend/SPEC.md §3), plus the browser's Back. The section is
// the one lit in the menu, so the walk's own; it links to its first page. The thing is the page itself. Nothing deeper: a deeper
// path is the Back button's. The section's other pages are reached from inside it (CP-66), so nothing folds here any more.
export function Trail({ thing, title }: { thing: ReactNode; /** the plain words of `thing`, to compare with the section's label */ title?: string }) {
  const { sections, lit } = useWalk();
  const path = usePathname() ?? "";
  // School setup is not a line of the menu's groups but it is where its pages are reached from (ADR 0321)
  const door = sections.find((d) => d.key === lit) ?? (inSetup(path) && path !== "/setup" ? { label: "School setup", pages: [{ href: "/setup" }] } : undefined);
  // a page that is a line of the menu is where the way starts: the lit line says so, and a path to its heading ("Learning ›") led nowhere (ADR 0321 point 11)
  if (door ? door.label === (title ?? thing) || path === door.pages[0].href : path.split("/").filter(Boolean).length < 2) return null;
  return (
    <div className="b-path mb-[var(--space-1)] items-center gap-[var(--space-2)] print:hidden">
    <Back />
    <nav aria-label="Where you are" data-trail className="min-w-0">
      <ol className="flex flex-nowrap items-center gap-[var(--space-1)]">
        {door ? (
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
