"use client";

import { unstable_isUnrecognizedActionError } from "next/navigation";
import { useEffect } from "react";
import { Card } from "@/components/cards";

// Any page that could not be built — most often because the database did not answer within
// eight seconds (lib/deadline.ts) — says so in words, with a way to try again. It sits at the app's
// root so it also catches the staff check in the section layout, which a nearer error file cannot.
// In production the error's own text never reaches the browser; the reference code matches it to
// the server's log.
export default function PageError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  // a page left open across a release: its button names an action the server no longer has, so nothing was sent on
  const left: unknown = error; // the check below narrows what it is given
  if (unstable_isUnrecognizedActionError(left))
    return (
      <main className="flex min-h-dvh items-start justify-center px-5 pt-24">
        <Card as="section" className="w-full max-w-xl" role="alert">
          <h1 className="text-body">Reload this page</h1>
          <div className="grid gap-[var(--space-2)] text-[length:var(--text-label)] leading-relaxed">
            <p>This page was opened before an update, so this click reached nothing and changed nothing. Reload it and try again.</p>
            <div>
              <button className="btn" type="button" onClick={() => window.location.reload()}>
                Reload
              </button>
            </div>
          </div>
        </Card>
      </main>
    );

  return (
    <main className="flex min-h-dvh items-start justify-center px-5 pt-24">
      <Card as="section" className="w-full max-w-xl" role="alert">
        <h1 className="text-body">This page could not load</h1>
        <div className="grid gap-[var(--space-2)] text-[length:var(--text-label)] leading-relaxed">
          <p>
            The database did not answer in time, the engine is restarting, or the server hit a problem while building
            the page. If you had just changed something, look at it again before changing it once more: it may have been made.
          </p>
          <p>Try again in a minute. If it keeps happening, tell Nimish the reference below.</p>
          <div className="flex flex-wrap items-center gap-[var(--space-2)]">
            <button className="btn" type="button" onClick={() => retry()}>
              Try again
            </button>
            {error.digest ? <span className="fact text-[length:var(--text-caption)] text-basalt/55">reference {error.digest}</span> : null}
          </div>
        </div>
      </Card>
    </main>
  );
}
