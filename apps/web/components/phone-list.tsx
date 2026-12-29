"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

/** On a phone each row of a table is a card, so a long table shows its first eight (globals.css `[data-phone-cap]`) and one press shows the rest. On a desk every row shows. */
const FIRST = 8;
export function PhoneList({ rows, children }: { /** How many rows the table under it holds. */ rows: number; children: ReactNode }) {
  const [all, setAll] = useState(false);
  const cut = !all && rows > FIRST;
  return (
    <div data-phone-cap={cut ? FIRST : undefined} className="grid grid-cols-[minmax(0,1fr)] gap-[var(--space-2)]">
      {children}
      {cut ? <Button type="button" variant="outline" className="w-fit md:hidden" onClick={() => setAll(true)}>Show all {rows}</Button> : null}
    </div>
  );
}
