"use server";

import { requireParent } from "@/lib/parent-session";

/** What the claim form sends: the amount in rupees, the day paid ("YYYY-MM-DD"), the UPI or bank reference, and one
 *  screenshot as base64 with its file ending (".jpg" after `readBill` shrinks a photo, else the file's own). */
export type ClaimInput = { amount: string; paid_on: string; reference: string; screenshot: { b64: string; ext: string } | null };
/** `error`: refused, in words that never repeat the reference; nothing was filed. `sent`: the claim is filed; `kept` says
 *  whether the screenshot reached the private store (false: the engine could not be reached or refused it). */
export type ClaimSaid = { error: string } | { sent: { amount: number; reference: string }; kept: boolean };

/** SKELETON (seed): files one payment claim for the signed-in parent's own family (`pii.parent_claim_payment`), then sends
 *  its screenshot to the engine (`POST /fees/claims/screenshot`). The brief is docs/loop/handoff/1136.md. */
export async function claimPayment(input: ClaimInput): Promise<ClaimSaid> {
  await requireParent();
  void input;
  throw new Error("not built yet (ticket #1136)");
}
