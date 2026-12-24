"use client";

import { useEffect, useRef } from "react";

/** Waits for the parent's WhatsApp message, then opens the page by itself. */
export function WaitForYes({ open }: { open: () => Promise<void> }) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    let over = false;
    const look = async () => {
      if (over || document.hidden) return;
      const said = await fetch("/login/parent/yes", { cache: "no-store" }).then((r) => r.json() as Promise<{ yes: boolean }>).catch(() => null);
      if (over || !said?.yes) return;
      over = true;
      form.current?.requestSubmit();
    };
    const every = setInterval(look, 3000);
    document.addEventListener("visibilitychange", look);
    return () => {
      over = true;
      clearInterval(every);
      document.removeEventListener("visibilitychange", look);
    };
  }, []);
  return (
    <form ref={form} action={open}>
      <p role="status" className="text-[length:var(--text-secondary)] text-[var(--ink-muted)]">
        Waiting for your message. This page opens by itself when it comes.
      </p>
    </form>
  );
}
