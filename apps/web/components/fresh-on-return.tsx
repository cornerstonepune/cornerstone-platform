"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

/** A press in here that opens another window (a parent's WhatsApp) writes down that it was opened: coming back to the console redraws the page, so what
 *  was sent reads as sent. */
export function FreshOnReturn({ children }: { children: ReactNode }) {
  const router = useRouter();
  return (
    <div
      className="contents"
      onClickCapture={(e) => {
        if (!(e.target as HTMLElement).closest?.('a[target="_blank"]')) return;
        window.addEventListener("focus", () => router.refresh(), { once: true });
      }}
    >
      {children}
    </div>
  );
}
