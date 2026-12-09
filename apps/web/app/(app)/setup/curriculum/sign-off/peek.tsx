"use client";

import { useState, type ReactNode } from "react";
import { Dialog } from "@/components/dialog";

// "Details" of a row in a proper window with a close button (Nimish's rule: long words never sit in a cell): the Cambridge statement's whole
// words and the objectives held against it.
export function Peek({ title, children }: { title: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn secondary" onClick={() => setOpen(true)} data-peek>
        Details
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={title}>
        {children}
      </Dialog>
    </>
  );
}
