"use client";
import { useEffect } from "react";

// One click, one request (live, 17 Dec 2026, 15:28-15:34 UTC). "Approve the pack" took 6-11 s while the server worked, the
// button showed nothing, and the educator pressed it again about every 3 s for six minutes: ~110 posts, each rebuilding the
// whole page (57 child reads), held the database's CPU at 100% and every other page waited behind it.
//
// So a form that runs a server action, once sent, is busy until its answer comes: a second press of it is dropped, and the
// button shows it is working. Only server-action forms (React writes a hidden `$ACTION_…` input into them); a filter (GET)
// or a form a client component handles itself is left alone. Busy ends when the page is redrawn by the answer, when the
// address changes, or after 20 s at the latest, so nothing stays locked.
const CAP_MS = 20_000;
const SETTLE_MS = 400; // the redraw that ends it comes after the request, never in the same instant as the press

function isActionForm(f: EventTarget | null): f is HTMLFormElement {
  return f instanceof HTMLFormElement && (f.method || "get").toLowerCase() !== "get" && !!f.querySelector('input[name^="$ACTION_"]');
}

export function SubmitGuard() {
  useEffect(() => {
    const busy = new Map<HTMLFormElement, { at: number; by: HTMLElement | null; timer: ReturnType<typeof setTimeout> }>();
    let href = location.href;

    const free = (f: HTMLFormElement) => {
      const b = busy.get(f);
      if (!b) return;
      clearTimeout(b.timer);
      busy.delete(f);
      f.removeAttribute("aria-busy");
      b.by?.removeAttribute("data-busy");
      b.by?.removeAttribute("aria-disabled");
    };
    const freeAll = () => [...busy.keys()].forEach(free);

    // window, capture: runs before React's own listener on the root, so a dropped press never reaches it
    const onSubmit = (e: SubmitEvent) => {
      const f = e.target;
      if (!isActionForm(f)) return;
      if (busy.has(f)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      const by = (e.submitter as HTMLElement | null) ?? null;
      f.setAttribute("aria-busy", "true");
      by?.setAttribute("data-busy", "");
      by?.setAttribute("aria-disabled", "true");
      busy.set(f, { at: Date.now(), by, timer: setTimeout(() => free(f), CAP_MS) });
    };

    // the answer redraws the page (or moves to another address): the press is over
    const seen = new MutationObserver(() => {
      if (!busy.size) return;
      if (location.href !== href) {
        href = location.href;
        freeAll();
        return;
      }
      const now = Date.now();
      for (const [f, b] of busy) if (!f.isConnected || now - b.at > SETTLE_MS) free(f);
    });
    seen.observe(document.body, { childList: true, subtree: true });

    window.addEventListener("submit", onSubmit, true);
    return () => {
      window.removeEventListener("submit", onSubmit, true);
      seen.disconnect();
      freeAll();
    };
  }, []);
  return null;
}
