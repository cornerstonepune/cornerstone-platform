import type { ReactNode } from "react";
import Link from "@/components/link";
import { rightOf } from "@/lib/page-rights";
import { myRights } from "@/lib/rights";

// The rest of the thing a page is about, one press away (ADR 0292): a child's care and parents, a class's register and timetable, a member of
// staff's leave and 1:1. One quiet row of links under the title. A link the person's rights do not open is not drawn, nor one with no address.
export type More = { label: string; href: string | null; attrs?: Record<`data-${string}`, string> };

export async function MoreAbout({ name, links, children }: { name: string; links: readonly More[]; /** drawn before the links, on the same row */ children?: ReactNode }) {
  const rights = await myRights();
  const opens = (href: string) => {
    const right = rightOf(href);
    return right === null || (right !== undefined && rights.includes(right));
  };
  return (
    <nav aria-label={`More about ${name}`} className="inline-flex flex-wrap items-center gap-x-[var(--space-3)]" data-more-about>
      {children}
      {links.map((l) =>
        l.href && opens(l.href) ? (
          <Link key={l.label} href={l.href} className="inline-flex min-h-[var(--tap)] items-center whitespace-nowrap text-[length:var(--text-label)]" {...l.attrs}>
            {l.label}
          </Link>
        ) : null,
      )}
    </nav>
  );
}
