"use client";

import { useLayoutEffect, type ComponentProps } from "react";
import Link from "@/components/link";

// Opening or closing a window (a row's Details) is a new page entry, and a new entry starts at the top of the document. The reader's place is
// saved when they click and put back when the next entry draws, only for the same path and only for a few seconds, so a later filter or search
// never fights them. The page scrolls; there is no list in a box of its own.
const PLACE = "cs.place";

export function savePlace() {
  try {
    sessionStorage.setItem(PLACE, JSON.stringify({ path: location.pathname, y: window.scrollY, at: Date.now() }));
  } catch {
    // storage refused (a private window): the page starts at the top, as after any page change
  }
}

export function restorePlace() {
  try {
    const raw = sessionStorage.getItem(PLACE);
    const p = raw ? (JSON.parse(raw) as { path: string; y: number; at: number }) : null;
    if (!p || p.path !== location.pathname || Date.now() - p.at > 10_000) return sessionStorage.removeItem(PLACE);
    window.scrollTo(0, p.y);
    // kept until the place was reached: a page still streaming in is too short at first, and its next part tries again
    if (Math.abs(window.scrollY - p.y) < 2) sessionStorage.removeItem(PLACE);
  } catch {
    // nothing saved, or storage refused
  }
}

/** A link that keeps the reader's place across the page entry it opens. */
export default function PlaceLink({ onClick, ...props }: ComponentProps<typeof Link>) {
  useLayoutEffect(restorePlace, []);
  return <Link scroll={false} {...props} onClick={(e) => { savePlace(); onClick?.(e); }} />;
}
