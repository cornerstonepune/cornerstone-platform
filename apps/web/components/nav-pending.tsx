"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

// The sign that a click was heard (10 Dec 2026: a child's name clicked showed nothing for up to 8 s while its page loaded). Links on a
// page do not load their page in advance (components/link.tsx), so until the server answers nothing moves. From the click on a link to
// another page of the site (or a filter form sent) until the new address is shown, a thin bar runs across the top of the window.
// One listener for the whole frame: no link, and no part of the kit, draws anything of its own.
function Bar() {
  // the address the click left from: while it is still the address shown, the new page is on its way
  const [from, setFrom] = useState<string | null>(null);
  const shown = `${usePathname()}?${useSearchParams()?.toString() ?? ""}`;
  // a new address shown ends the wait (React's "adjusting state when a prop changes"): going back to the old one later is no wait
  const [seen, setSeen] = useState(shown);
  if (seen !== shown) {
    setSeen(shown);
    setFrom(null);
  }
  const pending = from === shown;
  useEffect(() => {
    const here = () => location.pathname + location.search;
    const now = () => `${location.pathname}?${location.search.replace(/^\?/, "")}`;
    const onClick = (e: MouseEvent) => {
      // (no defaultPrevented check: the site's own links always prevent it, to move without a full load)
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const to = new URL(a.href, location.href);
      if (to.origin !== location.origin || to.pathname + to.search === here()) return;
      setFrom(now());
    };
    const onSubmit = (e: SubmitEvent) => {
      const f = e.target as HTMLFormElement | null;
      if (e.defaultPrevented || f?.method?.toLowerCase() !== "get") return;
      // a filter sent unchanged goes nowhere: no bar for it
      const to = new URL(f.action || location.href, location.href);
      const q = new URLSearchParams([...new FormData(f)].map(([k, v]) => [k, String(v)] as [string, string]));
      if (to.origin === location.origin && `${to.pathname}?${q}` !== now()) setFrom(now());
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit);
    };
  }, []);
  // never stuck: a page that does not come gives up the bar (the page itself says why, app/error.tsx)
  useEffect(() => {
    if (!pending) return;
    const t = setTimeout(() => setFrom(null), 30_000);
    return () => clearTimeout(t);
  }, [pending]);
  return (
    <span
      aria-hidden
      data-nav-pending={pending ? "" : undefined}
      className={`pointer-events-none fixed inset-x-0 top-0 z-50 h-1 bg-[var(--primary)] transition-opacity print:hidden ${pending ? "animate-pulse opacity-100" : "invisible opacity-0"}`}
    />
  );
}

export function NavPending() {
  return (
    <Suspense fallback={null}>
      <Bar />
    </Suspense>
  );
}
