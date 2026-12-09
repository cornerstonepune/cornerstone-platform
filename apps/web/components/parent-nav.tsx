"use client";

import { usePathname } from "next/navigation";
import Link from "@/components/link";
import { Icon, type IconName } from "@/lib/icons";

export type ParentTab = { href: string; label: string; icon: IconName; owns: readonly string[] };
export type ParentKid = { id: string; name: string };

// Home owns only its own path: every page sits under /parent, and only Home's own page is Home
const current = (path: string, t: ParentTab) => t.owns.some((o) => path === o || (o !== "/parent" && path.startsWith(`${o}/`)));

/** The tabs: in the top bar on a computer; the same nav is fixed to the foot of the screen on a phone, an icon over each word. */
export function ParentTabs({ tabs }: { tabs: readonly ParentTab[] }) {
  const path = usePathname();
  return (
    <nav
      aria-label="Parent menu"
      className="max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:border-t max-md:border-[var(--line)] max-md:bg-[var(--panel)] max-md:pb-[env(safe-area-inset-bottom)] md:mr-auto"
    >
      <ul className="flex md:gap-[var(--space-1)]">
        {tabs.map((t) => {
          const on = current(path, t);
          return (
            <li key={t.href} className="max-md:flex-1">
              <Link
                href={t.href}
                aria-current={on ? "page" : undefined}
                className={`flex min-h-[var(--tap)] items-center justify-center gap-[var(--space-2)] rounded-[var(--radius-control)] text-[length:var(--text-label)] font-semibold no-underline max-md:flex-col max-md:gap-0 max-md:py-[var(--space-1)] md:px-[var(--space-3)] ${on ? "bg-[var(--highlight)] text-[var(--ink)]" : "text-[var(--ink-muted)]"}`}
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

/** The family's children as chips: one link each to `?child=<id>`. `shown` is the child on show, worked out by the server from the
 *  family's own children; the link is the page shown only on Home, so only there is a chip `aria-current`. */
export function ParentKids({ kids, shown }: { kids: readonly ParentKid[]; shown?: string }) {
  const home = usePathname() === "/parent";
  if (kids.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-[var(--space-2)]" aria-label="Your children">
      {kids.map((k) => (
        <li key={k.id}>
          <Link
            href={`/parent?child=${k.id}`}
            aria-current={home && k.id === shown ? "page" : undefined}
            className={`inline-flex items-center gap-[var(--space-1)] rounded-[var(--radius-pill)] px-[var(--space-3)] py-[var(--space-1)] text-[length:var(--text-label)] font-semibold no-underline ${k.id === shown ? "bg-[var(--action)] text-[var(--action-ink)]" : "bg-[var(--action-soft)] text-[var(--action-soft-ink)]"}`}
          >
            <Icon name="child" size={16} />
            {k.name}
          </Link>
        </li>
      ))}
    </ul>
  );
}
