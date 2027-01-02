import { EntityLink } from "@/components/entity-link";
import { Notice } from "@/components/parts";
import { COVERS_WORDS, type Covers } from "@/lib/fee-services";
import type { Twin } from "./[family]/data";
import { dmy, rs, type Recorded } from "./data";

/** One reference saved twice is usually one transfer on two families (9 Dec): said, not refused (ADR 0185 item 14). */
export const sameRef = (t: Twin) => `Same reference as the ${t.last || "unnamed"} family's ${rs(t.amount)} of ${dmy(t.on)}: if one is a mistake, Fix it.`;

/** What was just saved, on the family's page: its receipt waits under Open now, ready to send. */
export function Saved({ done }: { done: Recorded }) {
  return (
    <>
      <Notice tone="neem">{rs(done.amount)} recorded for the {done.last ? <EntityLink kind="family" id={done.family}>{done.last}</EntityLink> : "unnamed"} family. Balance now {rs(done.balance)}.
        {/* a receipt for each thing it paid (ADR 0296) */}
        {done.receipts.map((r) => (
          <span key={r.no}> Receipt {r.no}{done.receipts.length > 1 && r.covers ? ` for ${COVERS_WORDS[r.covers as Covers].toLowerCase()}, ${rs(r.amount)}` : ""}.</span>
        ))}
      </Notice>
      {done.twin ? <Notice tone="terracotta" alert>{sameRef(done.twin)}</Notice> : null}
    </>
  );
}
