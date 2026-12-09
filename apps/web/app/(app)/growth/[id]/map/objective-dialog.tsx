"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { Dialog } from "@/components/dialog";

/** One objective over time (drawing SO-child-map, view B): opened from a cell by its address, so it can be sent; closing it
 *  goes back to the map. */
export function ObjectiveDialog({ title, back, children }: { title: ReactNode; back: string; children: ReactNode }) {
  const router = useRouter();
  return (
    <Dialog open wide title={title} onClose={() => router.replace(back, { scroll: false })}>
      {children}
    </Dialog>
  );
}
