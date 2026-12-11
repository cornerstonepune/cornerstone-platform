"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import Link from "@/components/link";
import { Icon, type IconName } from "@/lib/icons";
import { setActingAs } from "@/lib/acting-as";

// The person's menu, at the right of the bar (CP-66): one button at every width, and behind it the account, Acting as, the person's
// own pages (Leave, Claims, Stock: ADR 0216), Setup, help and sign out. It closes on Escape, on a click outside it, and when the page changes.
export function Person({ name, children }: { name: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // a page change closes the menu (a link inside it was followed): kept as the path it was opened on
  const path = usePathname();
  const [at, setAt] = useState(path);
  if (at !== path) {
    setAt(path);
    setOpen(false);
  }
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div ref={box} className="relative flex items-center">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="person-menu"
        aria-label={`${name}: account`}
        onClick={() => setOpen(!open)}
        className="flex min-h-[var(--tap)] min-w-[var(--tap)] cursor-pointer items-center justify-center gap-[var(--space-1)] rounded-[var(--radius-control)] px-[var(--space-1)] text-[var(--bar-ink)] hover:bg-[var(--bar-hover)] focus-visible:outline-[var(--bar-ink)]"
      >
        <Icon name="educator" size={22} />
        <Icon name="chevron-down" size={16} />
      </button>
      <div
        id="person-menu"
        data-person-menu
        className={`absolute top-full right-0 z-40 mt-[var(--space-1)] min-w-60 flex-col items-stretch gap-[var(--space-0)] rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--panel)] p-[var(--space-2)] text-[length:var(--text-label)] text-[var(--ink)] shadow-[var(--shadow-pop)] ${open ? "flex" : "hidden"}`}
      >
        {children}
      </div>
    </div>
  );
}

const ITEM = "flex min-h-[var(--tap)] items-center gap-[var(--space-2)] rounded-[var(--radius-control)] px-[var(--space-2)] text-[var(--ink)] no-underline hover:bg-[var(--surface)]";

/** The person's own pages (lib/menu.ts `mineFor`, ADR 0216): Leave, Claims and, for a keeper of a store, Stock. Here, never on the rail.
 *  `data-menu-section` tells the walk (components/frame/walk.tsx) that no rail line is lit on them. */
export function MineLinks({ lines }: { lines: readonly { key: string; label: string; icon: IconName; href: string }[] }) {
  const path = usePathname();
  if (!lines.length) return null;
  return (
    <nav aria-label="Yours" data-mine-links className="my-[var(--space-1)] border-y border-[var(--line)] py-[var(--space-1)]">
      <ul className="grid">
        {lines.map((l) => (
          <li key={l.key}>
            <Link href={l.href} data-menu-section={l.key} data-stock-link={l.key === "stock" ? "" : undefined} aria-current={path === l.href || path.startsWith(`${l.href}/`) ? "page" : undefined} className={ITEM}>
              <Icon name={l.icon} size={20} />
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Setup's page, which lists its own pages (Staff, Classes, Timetable rules, How it works). On a wide screen it is also the rail's foot; on a
 *  phone, whose tab bar has no foot, this is the way to it. */
export function SetupLink() {
  return (
    <Link href="/setup" className={ITEM}>
      <Icon name="setup" size={20} />
      Setup
    </Link>
  );
}

export function AccountLink({ name, classes }: { name: string; classes: string }) {
  return (
    <Link href="/login?view=forgot" title={`${classes}. Get a link to change your password`} data-testid="who" className="inline-flex min-h-[var(--tap)] items-center rounded-[var(--radius-control)] px-[var(--space-2)] hover:bg-[var(--surface)] gap-[var(--space-1)] whitespace-nowrap text-[var(--ink)] no-underline">
      <Icon name="educator" size={20} />
      <span className="truncate">{name}</span>
    </Link>
  );
}

/** The two-state switch: spoken (aria-checked) and shown as a word, never colour alone. */
export function ActingAsSwitch({ on }: { on: boolean }) {
  const [busy, go] = useTransition();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={busy}
      onClick={() => go(() => setActingAs(!on))}
      className="inline-flex min-h-[var(--tap)] cursor-pointer items-center gap-[var(--space-1)] whitespace-nowrap rounded-[var(--radius-control)] px-[var(--space-2)] text-[var(--ink)] hover:bg-[var(--surface)]"
    >
      <Icon name="acting-as" size={20} />
      <span>Acting as</span>
      <span className="font-semibold">{on ? "educator" : "yourself"}</span>
    </button>
  );
}
