import { EntityLink } from "@/components/entity-link";
import { Notice } from "@/components/parts";
import { ActionAnchor } from "@/components/ui/action";
import { COVERS_WORDS, type Covers } from "@/lib/fee-services";
import type { Twin } from "./[family]/data";
import { dmy, rs, type Recorded } from "./data";
import { whatsapp } from "./receipts/data";

/** One WhatsApp link per parent with a mobile; the site sends nothing. */
export const sendLinks = (family: string, send: Recorded["send"], no: string, amount: number, paidOn: string, covers?: string | null) =>
  send.parents.map((q) => (
    <ActionAnchor key={q.id} kind="send" icon="whatsapp" small href={whatsapp(q.phone, q.first, { no, amount, paidOn, applied: covers && covers in COVERS_WORDS ? [{ label: COVERS_WORDS[covers as Covers], amount }] : [] }, send.school, send.words)} target="_blank" rel="noopener">WhatsApp <EntityLink kind="family" id={family} inside>{q.first}</EntityLink></ActionAnchor>
  ));

/** One reference saved twice is usually one transfer on two families (9 Dec): said, not refused (ADR 0185 item 14). */
export const sameRef = (t: Twin) => `Same reference as the ${t.last || "unnamed"} family's ${rs(t.amount)} of ${dmy(t.on)}: if one is a mistake, Fix it.`;

/** What was just saved, with its receipt ready to send: the Fees page's window and the family's own page say the same. */
export function Saved({ done, below }: { done: Recorded; /** the page holds the receipt's own buttons under this */ below?: boolean }) {
  return (
    <>
      <Notice tone="neem">{rs(done.amount)} recorded for the {done.last ? <EntityLink kind="family" id={done.family}>{done.last}</EntityLink> : "unnamed"} family. Balance now {rs(done.balance)}.
        {/* a receipt for each thing it paid (ADR 0296), each with its own buttons */}
        {done.receipts.map((r) => (
          <span key={r.no}> Receipt {r.no}{done.receipts.length > 1 && r.covers ? ` for ${COVERS_WORDS[r.covers as Covers].toLowerCase()}, ${rs(r.amount)}` : ""}. {below ? null : sendLinks(done.family, done.send, r.no, r.amount, done.paidOn, r.covers)}</span>
        ))}
      </Notice>
      {done.twin ? <Notice tone="terracotta" alert>{sameRef(done.twin)}</Notice> : null}
    </>
  );
}
