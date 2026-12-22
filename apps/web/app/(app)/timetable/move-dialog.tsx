"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Dialog } from "@/components/dialog";

/** The last step of a move, over the page: on a phone the panel that held it sits far below the grid, so the press on the second lesson
 *  looked as if nothing had happened (22 Dec 2026). Closed without moving, the page goes back to no lesson chosen. */
export function MoveDialog({ leave, children }: { leave: string; children: ReactNode }) {
  const router = useRouter();
  return (
    <Dialog open onClose={() => router.push(leave, { scroll: false })} title="Move this lesson">
      {children}
    </Dialog>
  );
}
