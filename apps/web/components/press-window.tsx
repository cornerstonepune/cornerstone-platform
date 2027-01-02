"use client";

import { useState, type ReactNode } from "react";
import { Dialog } from "@/components/dialog";
import { ActionButton, type ActionKind } from "@/components/ui/action";
import { Button } from "@/components/ui/button";

/** One button and the window it opens, over the page the person is on (ADR 0334: a window does one thing). `kind`: one of the school's typed
 *  actions; left out, a plain button. `open`: a refused form opens its window again, with why. */
export function PressWindow({ press, title, kind, primary, small, wide, open: first = false, children }: { press: string; title: string; kind?: ActionKind; primary?: boolean; small?: boolean; wide?: boolean; open?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(first);
  const show = () => setOpen(true);
  return (
    <>
      {kind ? <ActionButton type="button" kind={kind} primary={primary} small={small} onClick={show}>{press}</ActionButton> : <Button type="button" variant="outline" size={small ? "sm" : undefined} onClick={show}>{press}</Button>}
      <Dialog open={open} onClose={() => setOpen(false)} title={title} wide={wide}>{children}</Dialog>
    </>
  );
}
