"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";

/** A group inside one table (components/data-table.tsx): its heading row, and its rows, put away until "Show them" where it starts closed. The rows
 *  stay in the page while put away, so a tick in them is never lost. Opened, focus goes to what can be pressed first in it. */
export function TableFold({ head, open, span, children }: { head: ReactNode; open: boolean; span: number; children: ReactNode }) {
  const [shown, setShown] = useState(open);
  const body = useRef<HTMLTableSectionElement>(null);
  const pressed = useRef(false);
  useEffect(() => {
    if (shown && pressed.current) body.current?.querySelector<HTMLElement>("input, button, a, select")?.focus();
  }, [shown]);
  return (
    <>
      <tbody>
        <tr className="under" data-fold={shown ? "open" : "closed"}>
          <td colSpan={span}>
            <span className="flex flex-wrap items-center gap-[var(--space-1)]">
              {head}
              {shown ? null : (
                <button type="button" className="btn secondary" aria-expanded={false} onClick={() => ((pressed.current = true), setShown(true))}>
                  Show them
                </button>
              )}
            </span>
          </td>
        </tr>
      </tbody>
      <tbody ref={body} hidden={!shown} className={shown ? undefined : "!hidden"}>
        {children}
      </tbody>
    </>
  );
}
