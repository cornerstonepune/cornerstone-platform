"use client";
import { ActionButton } from "@/components/ui/action";

// Print the ticked rows of a select-many table (ADR 0213, P4): marks the page, then the browser's print, where globals.css
// `[data-print-chosen]` hides the frame and every row that is not ticked. Nothing leaves the page: the paper is the list on screen.
export function PrintChosen({ children = "Print chosen" }: { children?: string }) {
  const print = () => {
    document.body.setAttribute("data-print-chosen", "");
    const done = () => {
      document.body.removeAttribute("data-print-chosen");
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    window.print();
  };
  return (
    <ActionButton kind="print" type="button" small onClick={print}>
      {children}
    </ActionButton>
  );
}
