import { revalidatePath } from "next/cache";
import type { Session } from "./auth";
import { sql, together } from "./db";
import { markWhatTrustSettles } from "./engine";
import { notTheirs, pagesOf } from "./whose-page";

/** What the sign-off answers: done; an answer is left for a person to judge; the copy is no child's; or a page of it may be another
 *  child's (or could not be checked), with the page, an answer on it (where a person says whose it is) and the child's Sr. No. */
export type SignedOff = { said: "done" | "left" | "no-paper" } | { said: "page"; why: string; page?: number; answer?: string; roll: string | null };

/** One paper signed off: every answer on it becomes evidence in the signer's name. The one sign-off, behind the assessment's "Sign it off"
 *  form and the paper's "All correct" button (both have checked first that the person may decide it and sees the paper).
 *
 *  Never where a page of the paper may be another child's, or could not be checked: held here, so no door signs such a paper off
 *  (lib/whose-page.ts). Never while an answer is left for a person to judge.
 *
 *  One transaction, two statements (`together`): the first takes the paper's own lock; the second, whose view of the rows therefore
 *  begins with the lock already held, counts what is left and confirms only where nothing is. Two people pressing at once sign it one
 *  after the other; the second sees what the first did, and an answer made to wait meanwhile, and never makes an answer evidence twice. */
export async function signPaperOff(me: Pick<Session, "email">, paper: string): Promise<SignedOff> {
  const pages = await pagesOf(paper);
  const doubt = await notTheirs(pages);
  if (doubt) {
    const [who] = await sql<{ roll: string | null }[]>`select ch.roll_no as roll from sheet_instance si left join child_now ch on ch.id = si.child_id where si.id = ${paper}::uuid`;
    const on = doubt.page && pages.find((p) => p.capture_id === doubt.page!.capture_id && p.file_page === doubt.page!.file_page);
    return { said: "page", why: doubt.said, page: doubt.page?.file_page, answer: on?.id, roll: who?.roll ?? null };
  }
  const own = await together(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${paper}::text, 0))`;
    const [row] = await tx<{ child: string | null; left: number }[]>`
      with own as materialized (
        select si.id, si.child_id as child,
               (select count(*)::int from item_result r join capture c on c.id = r.capture_id
                 where c.sheet_instance_id = si.id and c.superseded_by is null and r.status = 'needs_teacher') as left
        from sheet_instance si where si.id = ${paper}::uuid),
      done as (
        select coalesce(sum(confirm_results(o.child, ${me.email}, c.id)), 0)::int as n
        from own o join capture c on c.sheet_instance_id = o.id and c.superseded_by is null
        where o.child is not null and o.left = 0)
      select o.child, o.left, (select n from done) as confirmed from own o`;
    return row;
  });
  if (!own?.child) return { said: "no-paper" };
  if (own.left > 0) return { said: "left" };
  await markWhatTrustSettles();
  revalidatePath("/children/assessments");
  revalidatePath(`/growth/${own.child}`);
  return { said: "done" };
}
