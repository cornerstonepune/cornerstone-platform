"use client";

import { useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/** A window that its own button opens, and so does an address that asks for it (`?new=job`: the menu's New, ADR 0293). Closing it takes the word out of the
 *  address, so a reload or New pressed again behaves as it reads. */
export function useNew(what: string): [boolean, (open: boolean) => void] {
  const path = usePathname();
  const q = useSearchParams();
  const asked = q.get("new") === what;
  const [open, setOpen] = useState(false);
  return [
    open || asked,
    (on) => {
      setOpen(on);
      if (on || !asked) return;
      const rest = new URLSearchParams(q);
      rest.delete("new");
      window.history.replaceState(null, "", rest.size ? `${path}?${rest}` : path);
    },
  ];
}
