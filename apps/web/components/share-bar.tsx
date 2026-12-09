import type { Tone } from "./status-chip";

/** The state a share paid or collected is in (ADR 0185): under 50% red, 50 to under 75% amber, 75% and above green. One rule for the bar and the by-grade table. */
export const shareTone = (share: number): "act" | "wait" | "ok" => (share < 50 ? "act" : share < 75 ? "wait" : "ok");

/** How much of a whole is done (paid of owed): the words above, a thin bar under. The done part is always green (money in, work done);
 *  the part still to go takes `rest`, the state of what remains (red overdue, amber due soon), grey when nothing presses.
 *  `paid`: the words are money in, green and weight 600.
 *  `band`: the bar is filled in the share's band colour (`shareTone`) and drawn short under the figure with the percent beside it, right-aligned (a table's Paid column).
 *  `bandShare`: the share the band is coloured by, default the bar's own share (the fill and percent stay the bar's share).
 *  `amber`: the done part is amber, for a share that is short of what the school hopes for (attendance below its line), never red.
 *  A share is computed by the page (code computes every number); this draws it, clamped to 0–100. `big`: a panel's headline bar. */
export function ShareBar({ share, rest = "quiet", children, label, big, paid, band, bandShare, amber }: { share: number; rest?: Tone; children?: React.ReactNode; label: string; big?: boolean; paid?: boolean; band?: boolean; bandShare?: number; amber?: boolean }) {
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
  const pct = clamp(share);
  const bar = (
    <span className="b-share-bar" role="img" aria-label={label}>
      <i style={{ "--share": pct } as React.CSSProperties} />
    </span>
  );
  return (
    <span data-block="ShareBar" data-rest={rest} data-band={band ? shareTone(clamp(bandShare ?? share)) : undefined} data-big={big ? "" : undefined} data-paid={paid ? "" : undefined} data-amber={amber ? "" : undefined} className="b-share">
      {children ? <span className="b-share-words">{children}</span> : null}
      {band ? <span className="b-share-line">{bar}<span className="b-share-pct">{pct}%</span></span> : bar}
    </span>
  );
}

/** A money line split in two: what is paid (green) and what remains (its state's colour), each with its word, then the bar. */
export function PaidSplit({ paid, remaining, share, rest, paidWords, remainingWords, band, credit }: { credit?: string; paid: string; remaining: string; share: number; rest: Tone; paidWords?: string; remainingWords?: string; band?: boolean }) {
  return (
    <div data-block="PaidSplit" data-rest={rest} className="b-split">
      <div className="b-split-figs">
        <span className="b-split-paid"><span className="b-split-label">{paidWords ?? "Paid"}</span><strong className="num">{paid}</strong></span>
        <span className="b-split-rest"><span className="b-split-label">{credit ? "Credit" : (remainingWords ?? "Remaining")}</span><strong className={`num ${credit ? "text-[var(--state-ok)]" : ""}`}>{credit ?? remaining}</strong></span>
      </div>
      <ShareBar share={share} rest={rest} big band={band} label={`${Math.round(share)}% paid`} />
    </div>
  );
}
