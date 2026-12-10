"use client";

import { useActionState, useEffect, useState } from "react";
import { Notice } from "@/components/parts";
import { makeSignInLink } from "./actions";

/** Copy sign-in link: makes the parent's link and shows it once, in a read-only field with a Copy button (ADR 0175).
 *  The link lives only in this page's state: not in the address, not in the database. */
export function SignInLink({ family, parent, first }: { family: string; parent: string; first: string }) {
  const [made, act, busy] = useActionState(makeSignInLink, null);
  // which link the copy was for: a new link starts uncopied
  const [copy, setCopy] = useState<{ of: typeof made; ok: boolean } | null>(null);
  const copied = copy && copy.of === made ? (copy.ok ? "yes" : "no") : "";
  const [gone, setGone] = useState<typeof made>(null);
  // the link is not left on the page: it is cleared 60 seconds after it appears, and when the page is left
  useEffect(() => {
    if (!made?.ok) return;
    const t = setTimeout(() => setGone(made), 60_000);
    return () => clearTimeout(t);
  }, [made]);
  const shown = made && made === gone ? null : made;
  return (
    <div>
      <form action={act}>
        <input type="hidden" name="family" value={family} />
        <input type="hidden" name="parent" value={parent} />
        <button type="submit" className="b-act b-act-sm" disabled={busy} aria-label={`Copy sign-in link ${first}`}>
          Copy sign-in link
        </button>
      </form>
      {shown && !shown.ok ? (
        <Notice tone="terracotta" alert>
          {shown.said}
        </Notice>
      ) : null}
      {shown?.ok ? (
        <div className="mt-2 grid gap-2 text-[length:var(--text-label)]">
          <input readOnly aria-label="Sign-in link" className="input" value={shown.link} onFocus={(e) => e.currentTarget.select()} />
          <button
            type="button"
            className="b-btn"
            onClick={() => {
              void navigator.clipboard.writeText(shown.link).then(
                () => setCopy({ of: made, ok: true }),
                () => setCopy({ of: made, ok: false }),
              );
            }}
          >
            {copied === "yes" ? "Copied" : "Copy"}
          </button>
          {copied === "no" ? <p>Select the link and copy it.</p> : null}
          <p className="text-[var(--ink-muted)]">Works once, for 48 hours. Send it from the school&apos;s WhatsApp to {shown.to}.</p>
        </div>
      ) : null}
    </div>
  );
}
