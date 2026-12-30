"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";

// The button that decides a claim (CP-80): once pressed it waits, so a second press cannot decide the same claim twice. `main`: the one filled button of the view.
/** The next claim opens with its button where the last one's was: a second press meant for the last must not decide this one. */
const SETTLE_MS = 1000;

export function SubmitOnce({ children, busy, main }: { children: ReactNode; busy: string; main?: boolean }) {
  const { pending } = useFormStatus();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), SETTLE_MS);
    return () => clearTimeout(t);
  }, []);
  return (
    <button type="submit" disabled={pending || !ready} aria-busy={pending} data-ux={main ? "action" : undefined} className={main ? "btn" : "btn secondary"}>
      {pending ? busy : children}
    </button>
  );
}
