"use client";

import { useState, type ReactNode } from "react";
import { Dialog } from "@/components/dialog";
import { ActionButton } from "@/components/ui/action";

/** Record a payment, where the family is: the button, and the payment form in a window over the page. `open`: a refused payment opens it again, with why. */
export function PayWindow({ title, open: first = false, children }: { title: string; open?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(first);
  return (
    <>
      <ActionButton type="button" kind="pay" primary onClick={() => setOpen(true)}>Record a payment</ActionButton>
      <Dialog open={open} onClose={() => setOpen(false)} title={title}>{children}</Dialog>
    </>
  );
}
