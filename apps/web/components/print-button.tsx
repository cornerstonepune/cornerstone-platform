"use client";

import { ActionButton } from "@/components/ui/action";

/** The page as paper: the browser's print dialog (the app frame is hidden in print, so only the page prints). A typed print action (ADR 0213 P2). */
export function PrintButton({ label = "Print" }: { label?: string }) {
  return (
    <ActionButton kind="print" type="button" className="b-act print:hidden" onClick={() => window.print()}>
      {label}
    </ActionButton>
  );
}
