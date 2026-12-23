"use client";

import Link from "@/components/link";
import { ActionButton } from "@/components/ui/action";
import { Icon, type IconName } from "@/lib/icons";
import type { SectionKey } from "@/lib/menu";
import { usePop } from "./use-pop";

/** New (ADR 0293): the everyday things a person starts, from any page: two clicks to the form that does it, open (lib/menu.ts `NEW`). It draws only what
 *  the person's roles open. `section`: the menu line its page belongs to, so the rail lights the line the person has gone to. */
export function NewMenu({ things }: { things: readonly { key: string; label: string; icon: IconName; href: string; section?: SectionKey }[] }) {
  const { open, setOpen, box } = usePop();
  if (!things.length) return null;
  return (
    <div ref={box} className="relative flex items-center">
      <ActionButton kind="make" small type="button" aria-expanded={open} aria-controls="new-menu" onClick={() => setOpen(!open)} data-new-open="">
        New
      </ActionButton>
      <nav
        id="new-menu"
        aria-label="New"
        data-new-menu
        className={`absolute top-full right-0 z-40 max-md:right-auto max-md:left-0 mt-[var(--space-1)] min-w-60 rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--panel)] p-[var(--space-2)] text-[length:var(--text-label)] text-[var(--ink)] shadow-[var(--shadow-pop)] ${open ? "block" : "hidden"}`}
      >
        <ul className="grid">
          {things.map((t) => (
            <li key={t.key}>
              {/* the page it opens may be the one in view: the menu closes on the press, not only when the page changes */}
              <Link href={t.href} data-new={t.key} data-menu-section={t.section} onClick={() => setOpen(false)} className="flex min-h-[var(--tap)] items-center gap-[var(--space-2)] rounded-[var(--radius-control)] px-[var(--space-2)] whitespace-nowrap text-[var(--ink)] no-underline hover:bg-[var(--surface)]">
                <Icon name={t.icon} size={20} />
                {t.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
