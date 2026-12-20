"use client";

import { Suspense, use, useEffect } from "react";
import { useWalk } from "./walk";

// The installed app's icon shows what waits in Work (ADR 0262): navigator.setAppBadge from the page (the service worker sets it from a push).
// Where the browser has no badge API, nothing happens.
function Mark() {
  const total = use(useWalk().work).total;
  useEffect(() => {
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    if (total > 0) nav.setAppBadge?.(total)?.catch(() => undefined);
    else nav.clearAppBadge?.()?.catch(() => undefined);
  }, [total]);
  return null;
}

export function AppBadge() {
  return (
    <Suspense fallback={null}>
      <Mark />
    </Suspense>
  );
}
