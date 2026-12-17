"use client";
// While the engine writes a report (a background run; writing and reading a draft twice over outlasts the site's
// thirty seconds), the page asks the server again every few seconds, and stops once the run has ended. A hidden tab asks
// nothing until it is looked at again (live, 17 Dec 2026: every redraw reads the whole page, and tabs left open add up).
import { useRouter } from "next/navigation";
import { useEffect } from "react";

export function Refresh({ everyMs = 5000 }: { everyMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    const tick = () => {
      if (!document.hidden) router.refresh();
    };
    const t = setInterval(tick, everyMs);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [router, everyMs]);
  return null;
}
