"use client";

import { useLayoutEffect, type ComponentProps, type ReactNode } from "react";
import { useLinkStatus } from "next/link";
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
    // restored once, then gone: a later list (a filter or a tile) never jumps
    sessionStorage.removeItem(PLACE);
    if (!p || p.path !== location.pathname || Date.now() - p.at > 10_000) return;
    window.scrollTo(0, p.y);
  } catch {
    // nothing saved, or storage refused
  }
}

// The window's page is drawn on the server and can take seconds on a cold open (17 Dec: Fees Details ~6 s with nothing moving, read as
// "Details opens nothing"). The clicked link says so at once: its words pulse and the pointer waits until the window draws.
function Opening({ children }: { children: ReactNode }) {
  const { pending } = useLinkStatus();
  return <span className="place-link" data-pending={pending || undefined} aria-busy={pending || undefined}>{children}</span>;
}

/** A link that keeps the reader's place across the page entry it opens, and shows it is opening while that entry loads. */
export default function PlaceLink({ onClick, children, ...props }: ComponentProps<typeof Link>) {
  useLayoutEffect(restorePlace, []);
  return <Link scroll={false} {...props} onClick={(e) => { savePlace(); onClick?.(e); }}><Opening>{children}</Opening></Link>;
}
