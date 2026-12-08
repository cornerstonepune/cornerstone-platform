"use client";

import { useState, type MouseEvent } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import Link from "@/components/link";
import { Dialog } from "@/components/dialog";
import { ReportForm } from "@/components/report-form";
import { mapCounts } from "@/lib/workflows-actions";
import type { Measure } from "@/lib/workflows-map";

const LINK = "inline-flex min-h-[var(--tap)] items-center text-[var(--link)] underline";

// The map's code and the engine's map file load only when the dialog first opens, not with every page.
const EngineMap = dynamic(() => import("@/components/engine-map").then((m) => m.EngineMap), {
  ssr: false,
  loading: () => <p className="b-muted">Opening…</p>,
});

/** A plain press opens the dialog over this page (ADR 0187); a press that asks for a new tab or window (Ctrl, ⌘, Shift, middle button)
 *  still opens the full page, as any link does. */
const opensHere = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/** "Report a problem or suggest something", on every signed-in page (goals/feed_report_from_the_tool.yaml). It opens the form in a dialog
 *  over the page it was pressed on and carries that page, of which the form keeps only the path with the ids taken out. The full page
 *  (/feedback) also lists the person's own reports. */
export function ReportLink() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const from = path.startsWith("/feedback") ? "/" : path;
  const href = `/feedback?from=${encodeURIComponent(from)}`;
  return (
    <>
      <Link
        href={href}
        aria-label="Report a problem or suggest something"
        className={LINK}
        onClick={(e) => {
          if (!opensHere(e)) return;
          e.preventDefault();
          setOpen(true);
        }}
      >
        Report a problem or suggest something
      </Link>
      <Dialog open={open} onClose={() => setOpen(false)} title="Report a problem or suggest something">
        <p className="b-muted">Tell us what is broken, what you would like, or ask a question. It reaches the team, who decide what is built.</p>
        {open ? <ReportForm from={from} /> : null}
        <p className="b-muted">
          <Link href={href} className="text-[var(--link)] underline" onClick={() => setOpen(false)}>
            Your reports
          </Link>{" "}
          shows what you sent, and whether it was taken up or done.
        </p>
      </Dialog>
    </>
  );
}

/** The engineering map: for the groups whose rows name it (lib/access.ts `the_map`), at the foot beside the report link. It opens in a
 *  dialog over the page; its live numbers follow the map and never hold it back. */
export function MapLink() {
  const [counts, setCounts] = useState<Promise<Record<string, Measure> | null> | null>(null);
  return (
    <>
      <Link
        href="/setup/how-it-works"
        className={LINK}
        onClick={(e) => {
          if (!opensHere(e)) return;
          e.preventDefault();
          setCounts(mapCounts().catch(() => null));
        }}
      >
        How it works
      </Link>
      <Dialog open={!!counts} onClose={() => setCounts(null)} title="How it works" wide>
        <p className="b-muted">
          The twelve steps agreed with the school: what each does, what it hands on, what it has made so far, and which work for one subject only.
        </p>
        {counts ? <EngineMap counts={counts} /> : null}
      </Dialog>
    </>
  );
}
