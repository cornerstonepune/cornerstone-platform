"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Saved } from "@/components/edit-window";

/** What every window here keeps: open or not, the why, the save under way and what it said. */
export function useWindow(write: (why: string) => Promise<Saved>, after?: () => void) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, go] = useTransition();
  const [said, setSaid] = useState<Saved | null>(null);
  const [reason, setReason] = useState("");
  const save = () =>
    go(async () => {
      const r = await write(reason);
      setSaid(r);
      if (!r.ok) return;
      setOpen(false);
      setReason("");
      after?.();
      router.refresh();
    });
  return { show: () => (setSaid(null), setOpen(true)), window: { open, onClose: () => setOpen(false), reason, setReason, save, busy, said } };
}
