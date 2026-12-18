"use client";

// New messages without a reload (ADR 0260, no realtime service): every 4 s while the page is visible, ask the small route which threads
// moved since the newest stamp this page was drawn with, and redraw the page (router.refresh) when any did. Hidden: no asking; shown
// again: ask at once.
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

const EVERY_MS = 4000;

export function ChatPoll({ after }: { after: string }) {
  const router = useRouter();
  const seen = useRef(after);
  const busy = useRef(false);
  useEffect(() => {
    seen.current = after;
  }, [after]);
  useEffect(() => {
    const ask = async () => {
      if (busy.current || document.visibilityState !== "visible") return;
      busy.current = true;
      try {
        // a millisecond on: a stamp has microseconds the page's copy has lost, and must not look newer than itself
        const from = new Date(Date.parse(seen.current) + 1).toISOString();
        const r = await fetch(`/work/chat/since?after=${encodeURIComponent(from)}`, { cache: "no-store" });
        if (!r.ok) return;
        const j = (await r.json()) as { threads: { id: string; at: string }[] };
        if (j.threads.length) {
          seen.current = j.threads.reduce((m, t) => (t.at > m ? t.at : m), seen.current);
          router.refresh();
        }
      } catch {
        // offline for a moment: the next tick asks again
      } finally {
        busy.current = false;
      }
    };
    const timer = setInterval(ask, EVERY_MS);
    const shown = () => {
      if (document.visibilityState === "visible") void ask();
    };
    document.addEventListener("visibilitychange", shown);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", shown);
    };
  }, [router]);
  return null;
}
