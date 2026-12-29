import type { ReactNode } from "react";
import Link from "@/components/link";
import { mayOpen } from "@/lib/rights";

// The rest of the thing a page is about, one press away (ADR 0292): a child's care and parents, a class's register and timetable, a member of
// staff's leave and 1:1. One quiet row of links under the title. A link the person's rights do not open is not drawn, nor one with no address.
export type More = { label: string; href: string | null; attrs?: Record<`data-${string}`, string> };

export async function MoreAbout({ name, links, children }: { name: string; links: readonly More[]; /** drawn before the links, on the same row */ children?: ReactNode }) {
  const open = await Promise.all(links.map((l) => (l.href ? mayOpen(l.href) : false)));
  return (
    <nav aria-label={`More about ${name}`} className="inline-flex flex-wrap items-center gap-[var(--space-2)]" data-more-about>
      {children}
      {links.map((l, i) =>
        l.href && open[i] ? (
          <Link key={l.label} href={l.href} className="b-gchip whitespace-nowrap max-md:min-h-[var(--tap)]" {...l.attrs}>
            {l.label}
          </Link>
        ) : null,
      )}
    </nav>
  );
}
