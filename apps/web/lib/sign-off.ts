import { revalidatePath } from "next/cache";
import type { Session } from "./auth";
import { heldByAnother, together } from "./db";
import { markWhatTrustSettles } from "./engine";
import { notTheirs, pagesOf } from "./whose-page";

/** What the sign-off answers: done; an answer is left for a person to judge; the copy is no child's; a page of it may be another
 *  child's (or could not be checked), with the page, an answer on it (where a person says whose it is) and the child's Sr. No.; its scan
 *  was read again while it was being signed off; or another person is signing it off this moment. */
export type SignedOff =
  | { said: "done" | "left" | "no-paper" | "reread" | "busy" }
  | { said: "page"; why: string; page?: number; answer?: string; roll: string | null };
export const SIGN_OFF_SAYS = {
  reread: "was read again while it was being signed off: nothing was signed off; open it again",
  busy: "Someone else is signing this paper off: try again in a moment.",
};

/** One paper signed off: every answer on it becomes evidence in the signer's name. The one sign-off, behind the assessment's "Sign it off"
 *  form and the paper's "All correct" button (both have checked first that the person may decide it and sees the paper).
 *
 *  What it guarantees to every caller of THIS function (other doors that confirm answers do not come through here: the handoff lists them):
 *  - never where a page of the paper may be another child's, or could not be checked (lib/whose-page.ts);
 *  - never a scan that was not checked: the scans whose pages were checked are the ones confirmed, or nothing is;
 *  - never while an answer is left for a person to judge;
 *  - never twice, and never waiting long behind another sign-off of the same paper.
 *
 *  One transaction (`together`), in this order: the paper's own lock (given up on after a few seconds: `busy`); under it, whose page each
 *  page of the paper is; then one statement, whose view of the rows begins with the lock held, that counts what is left and confirms only
 *  where nothing is and the paper's live scans are still the ones just checked. Only the transaction's own connection is used inside it. */
export async function signPaperOff(me: Pick<Session, "email">, paper: string): Promise<SignedOff> {
  let out: SignedOff | { child: string };
  try {
    out = await together(async (tx): Promise<SignedOff | { child: string }> => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${paper}::text, 0))`;
      const pages = await pagesOf(paper, tx);
      const doubt = await notTheirs(pages);
      if (doubt) {
        const [who] = await tx<{ roll: string | null }[]>`select ch.roll_no as roll from sheet_instance si left join child_now ch on ch.id = si.child_id where si.id = ${paper}::uuid`;
        const on = doubt.page && pages.find((p) => p.capture_id === doubt.page!.capture_id && p.file_page === doubt.page!.file_page);
        return { said: "page", why: doubt.said, page: doubt.page?.file_page, answer: on?.id, roll: who?.roll ?? null };
      }
      const checked = [...new Set(pages.map((p) => p.capture_id))];
      const [own] = await tx<{ child: string | null; left: number; same: boolean }[]>`
        with seen as materialized (
          select si.id, si.child_id as child,
                 (select count(*)::int from item_result r join capture c on c.id = r.capture_id
                   where c.sheet_instance_id = si.id and c.superseded_by is null and r.status = 'needs_teacher'
                     and not exists (select 1 from answer_left_out x where x.item_result_id = r.id)) as left,
                 -- the scans that hold its answers now are the very ones whose pages were just checked
                 (select coalesce(array_agg(distinct c.id::text), '{}') from capture c join item_result r on r.capture_id = c.id
                   where c.sheet_instance_id = si.id and c.superseded_by is null) as live
          from sheet_instance si where si.id = ${paper}::uuid),
        own as materialized (select s.*, s.live <@ ${checked}::text[] and ${checked}::text[] <@ s.live as same from seen s),
        done as (
          select coalesce(sum(confirm_results(o.child, ${me.email}, c.id)), 0)::int as n
          from own o join capture c on c.sheet_instance_id = o.id and c.superseded_by is null
          where o.child is not null and o.left = 0 and o.same)
        select o.child, o.left, o.same, (select n from done) as confirmed from own o`;
      if (!own?.child) return { said: "no-paper" };
      if (!own.same) return { said: "reread" };
      if (own.left > 0) return { said: "left" };
      return { child: own.child };
    });
  } catch (e) {
    if (heldByAnother(e)) return { said: "busy" };
    throw e;
  }
  if ("said" in out) return out;
  await markWhatTrustSettles();
  revalidatePath("/children/assessments");
  revalidatePath(`/growth/${out.child}`);
  return { said: "done" };
}
