import type { Tone } from "./status-chip";

/** How much of a whole is done (paid of owed): the words above, a thin bar under. The done part is always green (money in, work done);
 *  the part still to go takes `rest`, the state of what remains (red overdue, amber due soon), grey when nothing presses.
 *  `paid`: the words are money in, green and weight 600.
 *  `amber`: the done part is amber, for a share that is short of what the school hopes for (attendance below its line), never red.
 *  A share is computed by the page (code computes every number); this draws it, clamped to 0–100. `big`: a panel's headline bar. */
export function ShareBar({ share, rest = "quiet", children, label, big, paid, amber }: { share: number; rest?: Tone; children?: React.ReactNode; label: string; big?: boolean; paid?: boolean; amber?: boolean }) {
  const pct = Math.max(0, Math.min(100, Math.round(share)));
  return (
    <span data-block="ShareBar" data-rest={rest} data-big={big ? "" : undefined} data-paid={paid ? "" : undefined} data-amber={amber ? "" : undefined} className="b-share">
      {children ? <span className="b-share-words">{children}</span> : null}
      <span className="b-share-bar" role="img" aria-label={label}>
        <i style={{ "--share": pct } as React.CSSProperties} />
      </span>
    </span>
  );
}

/** A money line split in two: what is paid (green) and what remains (its state's colour), each with its word, then the bar. */
export function PaidSplit({ paid, remaining, share, rest, paidWords, remainingWords }: { paid: string; remaining: string; share: number; rest: Tone; paidWords?: string; remainingWords?: string }) {
  return (
    <div data-block="PaidSplit" data-rest={rest} className="b-split">
      <div className="b-split-figs">
        <span className="b-split-paid"><span className="b-split-label">{paidWords ?? "Paid"}</span><strong className="num">{paid}</strong></span>
        <span className="b-split-rest"><span className="b-split-label">{remainingWords ?? "Remaining"}</span><strong className="num">{remaining}</strong></span>
      </div>
      <ShareBar share={share} rest={rest} big label={`${Math.round(share)}% paid`} />
    </div>
  );
}
