"use server";

// Receipts by email (ADR 0252): one receipt to its parents, every receipt not yet emailed, or one to yourself as a test. The site only
// queues rows of fee_receipt_send; the engine draws each receipt as a PDF and sends it, and only while config fees.receipt_email is on.
// Each press sends the first batch at once; the `receipt emails` job sends the rest. A refusal comes back as words, never an error.
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { engineSend } from "@/lib/engine";
import { school } from "@/lib/queries-coordinator";
import { emailOn } from "./data";
import { mustHold } from "@/lib/rights";

const back = (to: string, said: string): never => redirect(`${to}${to.includes("?") ? "&" : "?"}said=${encodeURIComponent(said)}`);

async function sendNow(): Promise<string> {
  if (!(await emailOn())) return " They go once receipt emails are switched on.";
  try {
    const res = await engineSend("/fees/receipts/send", null);
    if (!res.ok) return " The engine will send them within ten minutes.";
    const d = (await res.json()) as { sent: number; failed: number };
    return ` ${d.sent} sent now${d.failed ? `, ${d.failed} failed` : ""}; the rest go within ten minutes.`;
  } catch {
    return " The engine will send them within ten minutes.";
  }
}

/** Queues email rows: for one receipt (`no`), or every standing receipt of the chosen families; each parent with an email,
 *  once. → rows queued. */
async function queue(me: string, no: string | null, families: string[] = []): Promise<number> {
  const rows = await sql`
    insert into fee_receipt_send (tenant_id, payment_id, parent_id, channel, state, asked_by)
    select r.tenant_id, r.payment_id, p.id, 'email', 'queued', ${me}
    from fee_receipt r
    join parent p on p.family_id = r.family_id
    join pii.parent pp on pp.parent_id = p.id and nullif(btrim(pp.email), '') is not null
    where r.tenant_id = ${school()} and r.status <> 'cancelled' and (${no}::text is null or r.receipt_no = ${no})
      and (${no}::text is not null or r.family_id::text = any(${families}::text[]))
      and not exists (select 1 from fee_receipt_send s where s.payment_id = r.payment_id and s.parent_id = p.id
                      and s.channel = 'email' and s.state in ('queued', 'sent'))
    on conflict do nothing
    returning id`;
  return rows.length;
}

/** form: r (the receipt number). Its parents with an email get it as a PDF. */
export async function emailReceipt(f: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("receipts");
  const no = String(f.get("r") ?? "").slice(0, 40);
  // the Fees list and a family's Details send from where they are (Nimish 17 Dec); only a Fees address is gone back to
  const from = String(f.get("back") ?? "");
  const here = /^\/fees(\/|\?|$)/.test(from) && !from.startsWith("//") ? from.slice(0, 400) : `/fees/receipts?r=${encodeURIComponent(no)}`;
  // never sent unseen (Nimish 18 Dec): only the Send under the email's check (./view EmailCheck) carries seen
  if (f.get("seen") !== "1") redirect(`/fees/receipts?r=${encodeURIComponent(no)}&preview=email`);
  const n = await queue(me.email, no);
  if (!n) back(here, "Nothing to send: no parent of this family has an email, or it was already sent.");
  back(here, `${n} ${n === 1 ? "email" : "emails"} queued.${await sendNow()}`);
}

/** form: family (one or more, the Fees list's ticked rows), back. Every standing receipt of those families not yet emailed,
 *  to each parent with an email. */
export async function emailChosen(f: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("receipts");
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const families = f.getAll("family").map(String).filter((x) => UUID.test(x)).slice(0, 500);
  // never sent unseen (Nimish 18 Dec): the list's Email receipts opens the check (/fees/receipts?family=…), whose Send carries seen
  if (f.get("seen") !== "1") back("/fees", "Nothing was sent. Press Email receipts again to see the emails before they go.");
  const n = families.length ? await queue(me.email, null, families) : 0;
  back("/fees", n ? `${n} receipt ${n === 1 ? "email" : "emails"} queued.${await sendNow()}` : "Nothing to send: no receipt of those families is waiting for an email, or no parent has one.");
}

/** form: r. The receipt, as its PDF, to your own email: the check before parents get it. */
export async function testReceipt(f: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("receipts");
  const no = String(f.get("r") ?? "").slice(0, 40);
  const here = `/fees/receipts?r=${encodeURIComponent(no)}`;
  let said = "The engine did not answer. Try again in a minute.";
  try {
    const res = await engineSend("/fees/receipts/test", { receipt_no: no, email: me.email });
    if (res.ok) {
      const d = (await res.json()) as { sent: string | null };
      said = d.sent ? `Not sent: ${d.sent}.` : `Sent to ${me.email}. Check it before parents get theirs.`;
    }
  } catch {
    /* said stays */
  }
  back(here, said);
}
