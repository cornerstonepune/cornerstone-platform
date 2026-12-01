"use client";
import { useEffect, useRef, type ReactNode } from "react";

/** Where focus lands when the page comes back from a click: on this, whenever what it says (`on`) is new. */
export function Land({ on, children }: { on: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), [on]);
  return (
    <div ref={ref} tabIndex={-1} data-land="">
      {children}
    </div>
  );
}

/** Arrived at a paper with nothing said: focus is on its title (S21, keyboard order), unless the reader already put it somewhere. */
export function LandOnTitle() {
  useEffect(() => {
    if (!document.activeElement || document.activeElement === document.body) document.getElementById("panel-h")?.focus({ preventScroll: true });
  }, []);
  return null;
}
