import { sql } from "@/lib/db";

// What SO-parent-home reads (ADR 0145 item 3, ADR 0147): only through the `pii` doors that take the signed-in parent's
// id and work the family out themselves. Never a select from `pii.parent`, `pii.child`, `parent`, `family_child` or
// `fee_*` (the site is `app_web`: those come back empty or refused for a parent).

export type ParentChild = { child_id: string; first_name: string; last_name: string };
/** `pii.parent_account(parent)`: money as strings with two decimals; dates as "YYYY-MM-DD". Null when the family has no account. */
export type ParentAccount = { owed: string; paid: string; balance: string; due_now: string; next_due: string | null; next_amount: string | null };
/** One row of `pii.parent_requests(parent)` that the page shows (no answer: the school answers in WhatsApp, ADR 0147 item 4). */
export type SentRequest = {
  id: string;
  kind: "absence" | "concern" | "grievance";
  child_first_name: string | null;
  body: string;
  absent_from: string | null;
  absent_to: string | null;
  created_at: string;
};
export type ParentHome = { children: ParentChild[]; account: ParentAccount | null; sent: SentRequest[] };

/** The parent's page in three reads, side by side: `pii.parent_children`, `pii.parent_account`, `pii.parent_requests`
 *  (newest first, as the door returns them), each passed `parent` = `requireParent()`'s id. */
export async function parentHome(parent: string): Promise<ParentHome> {
  const [children, accounts, sent] = await Promise.all([
    sql<ParentChild[]>`select child_id, first_name, last_name from pii.parent_children(${parent})`,
    sql<ParentAccount[]>`select owed::text, paid::text, balance::text, due_now::text, next_due::text, next_amount::text from pii.parent_account(${parent})`,
    sql<SentRequest[]>`select id, kind, child_first_name, body, absent_from::text, absent_to::text, created_at::text from pii.parent_requests(${parent})`,
  ]);
  return { children: [...children], account: accounts[0] ?? null, sent: [...sent] };
}
