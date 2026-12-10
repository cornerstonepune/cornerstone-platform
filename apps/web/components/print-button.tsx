"use client";

import { ActionButton } from "@/components/ui/action";

/** The page as paper: the browser's print dialog (the app frame is hidden in print, so only the page prints). The typed `print`
 *  action (ADR 0213, P2). */
export function PrintButton({ label = "Print" }: { label?: string }) {
  return (
    <span className="print:hidden">
      <ActionButton kind="print" type="button" onClick={() => window.print()}>
        {label}
      </ActionButton>
    </span>
  );
}
