import type { Covers } from "@/lib/fee-services";

/** The office's own click on an invoice (ADR 0335): it makes that parent's pay link and opens their WhatsApp with the invoice written. `parent`: their
 *  place among the parents with a number; `upto`: what falls due by that day; `covers`: one of the three alone. */
export const invoiceHref = (family: string, parent: number, upto: string, covers?: Covers | null) => `/fees/${family}/whatsapp?parent=${parent}&upto=${upto}${covers ? `&covers=${covers}` : ""}`;
