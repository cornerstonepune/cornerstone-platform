import { classSaid } from "@/lib/grade-said";
import type { ReactNode } from "react";
import { Back } from "@/components/back";
import Link from "@/components/link";
import type { Crumb } from "@/lib/detail-trail";

// The full path above a page's title where one door is not enough (a curriculum page, a head of the profit and loss), with Back beside it as on every page (trail.tsx): every part a link, the page itself last and plain (Nimish, 19 Nov 2026). On a phone
// only the first, the parent and the page itself stay, so the path is one line; the parent is the way back.
export function Crumbs({ parts, here }: { parts: Crumb[]; here: ReactNode }) {
  const parent = parts.length - 1;
  return (
    <div className="b-path mb-[var(--space-1)] items-center gap-[var(--space-2)] print:hidden">
    <Back />
    <nav aria-label="Where you are" data-trail data-crumbs className="min-w-0">
      <ol className="flex flex-wrap items-center gap-x-[var(--space-1)]">
        {parts.map((c, i) => (
          <li key={`${c.label}-${i}`} className={`inline-flex min-w-0 items-center gap-[var(--space-1)] ${i > 0 && i < parent ? "max-sm:hidden" : ""}`}>
            {/* a step whose name is a sentence is cut, so the path stays a path; its words are whole on its own page (page check 96, 103) */}
            <Link href={c.href ?? "#"} data-trail-door={i === 0 ? "" : undefined} data-crumb title={c.label.length > 32 ? classSaid(c.label) : undefined} className="max-w-56">
              <span className="min-w-0 truncate">{classSaid(c.label)}</span>
            </Link>
            <span aria-hidden="true">›</span>
          </li>
        ))}
        <li className="min-w-0 max-w-full">
          <span aria-current="page" className="block truncate font-semibold text-[var(--ink)]">
            {typeof here === "string" ? classSaid(here) : here}
          </span>
        </li>
      </ol>
    </nav>
    </div>
  );
}
