"use client";

import { useState, type MouseEvent } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import Link from "@/components/link";
import { Dialog } from "@/components/dialog";
import { ReportForm } from "@/components/report-form";
import type { Measure } from "@/lib/workflows-map";
import { Icon } from "@/lib/icons";

const LINK = "inline-flex min-h-[var(--tap)] items-center text-[var(--link)] underline";

// The map's code and the engine's map file load only when the dialog first opens, not with every page.
const EngineMap = dynamic(() => import("@/components/engine-map").then((m) => m.EngineMap), {
  ssr: false,
  loading: () => <p className="b-muted">Opening…</p>,
});

/** A plain press opens the dialog over this page (ADR 0187); a press that asks for a new tab or window (Ctrl, ⌘, Shift, middle button)
 *  still opens the full page, as any link does. */
const opensHere = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/** The map's live numbers, by a plain GET (app/api/how-it-works): null when the database was slow or the request failed. */
const mapCounts = (): Promise<Record<string, Measure> | null> =>
  fetch("/api/how-it-works", { cache: "no-store" })
    .then((r) => (r.ok ? (r.json() as Promise<{ counts: Record<string, Measure> | null }>) : null))
    .then((b) => b?.counts ?? null)
    .catch(() => null);

// in the top bar, drawn as Help is: a drawing and a short word (the drawing alone on a phone); its name says the whole of it
const BAR = "flex min-h-[var(--tap)] items-center gap-[var(--space-2)] whitespace-nowrap rounded-[var(--radius-control)] px-[var(--space-2)] text-[var(--bar-ink)] no-underline hover:bg-[var(--surface)] hover:text-[var(--ink)]";

/** "Report a problem or suggest something", in the top bar of every signed-in page (ADR 0241; it was at the foot) (goals/feed_report_from_the_tool.yaml). It opens the form in a dialog
 *  over the page it was pressed on and carries that page, of which the form keeps only the path with the ids taken out. The full page
 *  (/feedback) also lists the person's own reports. */
export function ReportLink() {
  const path = usePathname();
  // the page it was opened on: the footer stays on every page, so the dialog closes when the page changes (a link pressed inside it)
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === path;
  const setOpen = (on: boolean) => setOpenAt(on ? path : null);
  const from = path.startsWith("/feedback") ? "/" : path;
  const href = `/feedback?from=${encodeURIComponent(from)}`;
  return (
    <>
      <Link
        href={href}
        aria-label="Report a problem or suggest something"
        title="Report a problem: what went wrong, what you expected, a screenshot"
        data-ux="report"
        className={BAR}
        onClick={(e) => {
          if (!opensHere(e)) return;
          e.preventDefault();
          setOpen(true);
        }}
      >
        <Icon name="fix-this" size={20} />
        <span className="max-[700px]:sr-only">Report a problem</span>
      </Link>
      <Dialog open={open} onClose={() => setOpen(false)} title="Report a problem or suggest something">
        <p className="b-muted">Tell us what is broken, what you expected, or what you would like; add a screenshot if it helps. It reaches the team, who fix it or decide what is built.</p>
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
  const path = usePathname();
  // the numbers asked for, and the page the dialog was opened on: it closes when the page changes
  const [asked, setAsked] = useState<{ at: string; counts: Promise<Record<string, Measure> | null> } | null>(null);
  const counts = asked?.at === path ? asked.counts : null;
  const setCounts = (c: Promise<Record<string, Measure> | null> | null) => setAsked(c ? { at: path, counts: c } : null);
  return (
    <>
      <Link
        href="/setup/how-it-works"
        className={LINK}
        onClick={(e) => {
          if (!opensHere(e)) return;
          e.preventDefault();
          setCounts(mapCounts());
        }}
      >
        How it works
      </Link>
      <Dialog open={!!counts} onClose={() => setCounts(null)} title="How it works" wide>
        <p className="b-muted">
          The twelve steps agreed with the school: what each does, what it hands on, what it has made so far, and which work for one subject only.
        </p>
        {counts ? <EngineMap counts={counts} idPrefix="d-" /> : null}
      </Dialog>
    </>
  );
}
