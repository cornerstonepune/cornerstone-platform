"use server";

import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";

// SO-care, the office's writes (ticket #1137). Each one: `requireStaff()` then `namesMayShow()` in its own body, then
// one call of the database's own function, never a write of `fee_payment` or `fee_charge` here.
// SKELETON (seed of #1137): the builder writes the bodies.
const HERE = "/fees/care";

/** Accept (records the amount that reached the bank) or reject (with a reason the parent reads) one claim:
 *  `payment_claim_decide(school, claim, accept, amount, reason, me.email)`. */
export async function decideClaim(form: FormData): Promise<void> {
  await requireStaff();
  if (!(await namesMayShow())) redirect(HERE);
  void form;
  redirect(HERE);
}

/** Change or cancel (no slots) a child's booking after the window: `care_book(school, child, campus, month, slots, me.email, true)`. */
export async function changeBooking(form: FormData): Promise<void> {
  await requireStaff();
  if (!(await namesMayShow())) redirect(HERE);
  void form;
  redirect(HERE);
}

/** A new rate row from a month (an old row is never edited), or the booking window's new value. */
export async function saveRates(form: FormData): Promise<void> {
  await requireStaff();
  if (!(await namesMayShow())) redirect(HERE);
  void form;
  redirect(HERE);
}
