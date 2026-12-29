"use client";

import { usePathname } from "next/navigation";
import Link from "@/components/link";
import { Icon, type IconName } from "@/lib/icons";

export type ParentTab = { href: string; label: string; icon: IconName; owns: readonly string[] };
export type ParentKid = { id: string; name: string };

// Home owns only its own path: every page sits under /parent, and only Home's own page is Home
const current = (path: string, t: ParentTab) => t.owns.some((o) => path === o || (o !== "/parent" && path.startsWith(`${o}/`)));

// the pages that show one child: a chip stays on them
const SHOWS = ["/parent", "/parent/progress", "/parent/timetable"];

/** The tabs: in the top bar on a computer; the same nav is fixed to the foot of the screen on a phone, an icon over each word. `child`, when
 *  one was chosen, rides on every link so the next page shows the same child. */
export function ParentTabs({ tabs, child }: { tabs: readonly ParentTab[]; child?: string }) {
  const path = usePathname();
  return (
    <nav
      aria-label="Parent menu"
      className="max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:border-t max-md:border-[var(--line)] max-md:bg-[var(--ground)] max-md:px-[var(--space-0)] max-md:pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="flex md:-mb-px md:gap-[var(--space-2)]">
        {tabs.map((t) => {
          const on = current(path, t);
          return (
            <li key={t.href} className="max-md:flex-1">
              <Link
                href={child ? `${t.href}?child=${child}` : t.href}
                aria-current={on ? "page" : undefined}
                className={`flex min-h-[var(--tap)] items-center justify-center gap-[var(--space-1)] font-semibold no-underline max-md:min-h-[calc(var(--tap)+var(--space-2))] max-md:flex-col max-md:gap-0 max-md:text-[length:var(--text-label)] md:border-b-2 md:px-[var(--space-2)] md:text-[length:var(--text-body)] ${on ? "text-[var(--ink)] md:border-[var(--ink)]" : "text-[var(--ink-muted)] md:border-transparent hover:text-[var(--ink)]"}`}
              >
                <Icon name={t.icon} size={20} />
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** The family's children as chips: one link each to `?child=<id>`, on Progress or Timetable that same page, else Home. `shown` is the child on
 *  show, worked out by the server from the family's own children; a chip is lit, and `aria-current`, only on a page about one child:
 *  Fees, Receipts and Messages are the whole family's. */
export function ParentKids({ kids, shown }: { kids: readonly ParentKid[]; shown?: string }) {
  const path = usePathname();
  const page = SHOWS.includes(path) ? path : "/parent";
  if (kids.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-[var(--space-2)]" aria-label="Your children">
      {kids.map((k) => (
        <li key={k.id}>
          <Link
            href={`${page}?child=${k.id}`}
            aria-current={page === path && k.id === shown ? "page" : undefined}
            className={`inline-flex min-h-[calc(var(--tap)-var(--space-1))] items-center gap-[var(--space-1)] rounded-[var(--radius-pill)] border px-[var(--space-3)] text-[length:var(--text-secondary)] font-semibold no-underline ${page === path && k.id === shown ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--ground)]" : "border-[var(--line-control)] bg-[var(--ground)] text-[var(--ink)]"}`}
          >
            <Icon name="child" size={16} />
            {k.name}
          </Link>
        </li>
      ))}
    </ul>
  );
}
