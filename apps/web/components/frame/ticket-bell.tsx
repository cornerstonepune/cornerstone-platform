"use client";

import { Suspense, use, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "@/components/link";
import { Icon } from "@/lib/icons";
import { classWords } from "@/lib/ticket-words";
import { PhoneAlerts } from "./phone-alerts";
import { useWalk } from "./walk";

// The bell (ADR 0236, Nimish 15 Dec 2026: "how will a teacher even know a ticket has come"): at the right of the bar, for a person who
// holds the tickets right. Its badge is what waits on them, red when any of it is late; behind it, the first few (late first, then due
// soonest), each opening its ticket. It closes on Escape, a click outside it, and a page change, as the person's menu does.
export function TicketBell() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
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
    <div ref={box} data-ticket-bell className="relative flex items-center">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="ticket-bell"
        onClick={() => setOpen(!open)}
        className="relative flex min-h-[var(--tap)] min-w-[var(--tap)] cursor-pointer items-center justify-center rounded-[var(--radius-control)] px-[var(--space-1)] text-[var(--bar-ink)] hover:bg-[var(--bar-hover)] focus-visible:outline-[var(--bar-ink)]"
      >
        <Icon name="tickets" size={22} />
        <Suspense fallback={<span className="sr-only">Parents waiting</span>}>
          <BellCount />
        </Suspense>
      </button>
      <div
        id="ticket-bell"
        className={`absolute top-full right-0 z-40 mt-[var(--space-1)] w-80 max-w-[calc(100vw-var(--space-4))] flex-col gap-[var(--space-1)] rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--panel)] p-[var(--space-2)] text-[length:var(--text-label)] text-[var(--ink)] shadow-[var(--shadow-pop)] ${open ? "flex" : "hidden"}`}
      >
        <Suspense fallback={null}>
          <BellList />
        </Suspense>
        <PhoneAlerts />
      </div>
    </div>
  );
}

function BellCount() {
  const w = use(useWalk().tickets);
  return (
    <>
      <span className="sr-only">{w.n ? `${w.n} ${w.n === 1 ? "parent" : "parents"} waiting on you${w.late ? `, ${w.late} late` : ""}` : "No parent is waiting on you"}</span>
      {w.n ? (
        <span
          aria-hidden="true"
          data-bell-count={w.n}
          data-late={w.late ? "" : undefined}
          className={`absolute top-[var(--space-0)] right-[var(--space-0)] rounded-[var(--radius-pill)] px-[var(--space-1)] text-[length:var(--text-label)] font-semibold tabular-nums ${w.late ? "bg-[var(--state-late)] text-[var(--ground)]" : "bg-[var(--action-soft)] text-[var(--action-soft-ink)]"}`}
        >
          {w.n.toLocaleString("en-IN")}
        </span>
      ) : null}
    </>
  );
}

function BellList() {
  const w = use(useWalk().tickets);
  if (!w.n) return <p className="px-[var(--space-2)] py-[var(--space-1)] text-[var(--ink-muted)]">No parent is waiting on you.</p>;
  return (
    <>
      <p className="px-[var(--space-2)] font-semibold">
        {w.n.toLocaleString("en-IN")} {w.n === 1 ? "parent is" : "parents are"} waiting on you{w.late ? `, ${w.late} late` : ""}
      </p>
      <ul className="grid">
        {w.top.map((t) => (
          <li key={t.id}>
            <Link href={`/children/parents?t=${t.id}`} data-bell-ticket={t.id} className="flex min-h-[var(--tap)] items-center gap-[var(--space-2)] rounded-[var(--radius-control)] px-[var(--space-2)] text-[var(--ink)] no-underline hover:bg-[var(--surface)]">
              <span className={`whitespace-nowrap font-semibold ${t.late ? "text-[var(--state-late)]" : ""}`}>{t.late ? "Late" : `Level ${t.level}`}</span>
              <span className="min-w-0 truncate">
                {t.type_label ?? "Not sorted yet"} · {classWords(t.class_label)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Link href="/children/parents" className="px-[var(--space-2)] py-[var(--space-1)]">
        All parents&rsquo; tickets
      </Link>
    </>
  );
}
