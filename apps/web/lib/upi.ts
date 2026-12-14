import QRCode from "qrcode";

/** A UPI "pay" link to the school's own UPI id (config `fees.pay_to.upi`): the parent's UPI app opens with the payee,
 *  the amount and a note already filled in. Money goes straight to the school's bank; no gateway sits in between.
 *  Only the fields every UPI app reads (NPCI's linking spec): pa, pn, am, cu, tn. No `tr`/`mc`: those belong to a
 *  merchant integration the school does not have, and a made-up one makes apps refuse the payment. */
export function upiPayLink(to: { upi: string; account_name?: string }, amount: number, note: string): string {
  const q = new URLSearchParams({ pa: to.upi.trim(), pn: (to.account_name ?? "").trim(), am: amount.toFixed(2), cu: "INR", tn: note.slice(0, 50) });
  if (!q.get("pn")) q.delete("pn");
  // "@" kept as it is in pa: some UPI apps do not read "%40" back
  return `upi://pay?${q.toString().replace(/\+/g, "%20").replace(/^pa=([^&]*)/, (_, v: string) => `pa=${v.replace(/%40/gi, "@")}`)}`;
}

/** The note the school sees on its bank line: "School fees" and the family's reference (ADR 0227 item 2), never a
 *  child's name: the note travels through two banks. */
export function upiNote(familyRef: string): string {
  return `School fees ${familyRef}`.trim();
}

/** The same link as a QR picture (PNG data URL), for a parent on a laptop to scan with their phone. */
export function upiQr(link: string): Promise<string> {
  return QRCode.toDataURL(link, { margin: 1, width: 220, errorCorrectionLevel: "M" });
}

/** UPI apps usually stop at Rs 1 lakh a day per payer (each bank sets its own limit); above it, bank transfer. */
export const UPI_DAY_LIMIT = 100000;
