"use client";
import { ActionButton } from "@/components/ui/action";

export function PrintButton() {
  return (
    <span className="print:hidden">
      <ActionButton kind="print" type="button" onClick={() => window.print()}>
        Print or save as PDF
      </ActionButton>
    </span>
  );
}
