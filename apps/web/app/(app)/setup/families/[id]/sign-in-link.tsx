"use client";

import { useActionState, useEffect, useState } from "react";
import { Notice } from "@/components/parts";
import { cancelLink, makeSignInLink } from "./actions";

/** Copy sign-in link: the parent's own lasting link (ADR 0298), in a read-only field with a Copy button. The link lives only in this
 *  page's state: not in the address, not in the database. `live`: they hold a link that opens, so it can be cancelled. */
export function SignInLink({ family, parent, first, live }: { family: string; parent: string; first: string; live: boolean }) {
  const [made, act, busy] = useActionState(makeSignInLink, null);
  const [cancelled, cancel, cancelling] = useActionState(cancelLink, null);
  const [sure, setSure] = useState(false);
  // which link the copy was for: a new link starts uncopied
  const [copy, setCopy] = useState<{ of: typeof made; ok: boolean } | null>(null);
  const copied = copy && copy.of === made ? (copy.ok ? "yes" : "no") : "";
  const [gone, setGone] = useState<typeof made>(null);
  // the link is not left on the page: it is cleared 60 seconds after it appears, and when the page is left
  useEffect(() => {
    if (!made?.ok) return;
    // the button says Copy, so it copies; where the browser wants a press of its own, the Copy beside the link does it
    navigator.clipboard?.writeText(made.link).then(() => setCopy({ of: made, ok: true }), () => undefined);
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
      {live || shown?.ok ? (
        sure ? (
          <form action={cancel} onSubmit={() => setSure(false)} className="mt-2 grid gap-2 text-[length:var(--text-label)]">
            <input type="hidden" name="parent" value={parent} />
            <p>{first}&apos;s link stops opening and their phones are signed out.</p>
            <span className="flex flex-wrap gap-2">
              <button type="submit" className="b-act b-act-sm">
                Yes, cancel it
              </button>
              <button type="button" className="b-act b-act-sm" onClick={() => setSure(false)}>
                Keep it
              </button>
            </span>
          </form>
        ) : (
          <button type="button" className="b-act b-act-sm mt-2" disabled={cancelling} onClick={() => setSure(true)} aria-label={`Cancel link ${first}`}>
            Cancel link
          </button>
        )
      ) : null}
      {cancelled ? <Notice tone={cancelled.ok ? "neem" : "terracotta"}>{cancelled.said}</Notice> : null}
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
          <p className="text-[var(--ink-muted)]">It does not run out. Send it from the school&apos;s WhatsApp to {shown.to}.</p>
        </div>
      ) : null}
    </div>
  );
}
