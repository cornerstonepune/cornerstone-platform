"use client";

/** The page as paper: the browser's print dialog (the app frame is hidden in print, so only the page prints). */
export function PrintButton({ label = "Print" }: { label?: string }) {
  return (
    <button type="button" className="btn secondary print:hidden" onClick={() => window.print()}>
      {label}
    </button>
  );
}
