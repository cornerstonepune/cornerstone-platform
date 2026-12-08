"use client";

import { useActionState, useState } from "react";
import { Notice } from "@/components/parts";
import { makeSignInLink } from "./actions";

/** Copy sign-in link: makes the parent's link and shows it once, in a read-only field with a Copy button (ADR 0175).
 *  The link lives only in this page's state: not in the address, not in the database. */
export function SignInLink({ family, parent, first }: { family: string; parent: string; first: string }) {
  const [made, act, busy] = useActionState(makeSignInLink, null);
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <form action={act}>
        <input type="hidden" name="family" value={family} />
        <input type="hidden" name="parent" value={parent} />
        <button type="submit" className="b-btn" disabled={busy} aria-label={`Copy sign-in link ${first}`}>
          Copy sign-in link
        </button>
      </form>
      {made && !made.ok ? (
        <Notice tone="terracotta" alert>
          {made.said}
        </Notice>
      ) : null}
      {made?.ok ? (
        <div className="mt-2 grid gap-2 text-[length:var(--text-label)]">
          <input readOnly aria-label="Sign-in link" className="input" value={made.link} onFocus={(e) => e.currentTarget.select()} />
          <button
            type="button"
            className="b-btn"
            onClick={() => {
              void navigator.clipboard.writeText(made.link).then(() => setCopied(true));
            }}
          >
            {copied ? "Copied" : "Copy"}
          </button>
          <p className="text-[var(--ink-muted)]">Works once, for 48 hours. Send it from the school&apos;s WhatsApp to {made.to}.</p>
        </div>
      ) : null}
    </div>
  );
}
