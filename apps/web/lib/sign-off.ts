import { revalidatePath } from "next/cache";
import type { Session } from "./auth";
import { sql } from "./db";
import { markWhatTrustSettles } from "./engine";

/** One paper signed off: every answer on it becomes evidence in the signer's name. The one sign-off, behind the assessment's "Sign it off"
 *  form and the paper's "All correct" button (both have checked first that the person may decide it and sees the paper). Never while an
 *  answer is left for a person to judge (`left`); a copy that is no child's is no paper to sign (`no-paper`).
 *
 *  One statement (the pooler rules out a transaction of several: lib/db.ts): it takes the paper's own lock, counts what is left and
 *  confirms. Two people pressing at once sign it one after the other, and the second finds nothing left to confirm: an answer never
 *  becomes evidence twice. */
export async function signPaperOff(me: Pick<Session, "email">, paper: string): Promise<"done" | "left" | "no-paper"> {
  const [own] = await sql<{ child: string | null; left: number }[]>`
    with held as materialized (select pg_advisory_xact_lock(hashtextextended(${paper}::text, 0)) as lock),
    own as (
      select si.id, si.child_id as child,
             (select count(*)::int from item_result r join capture c on c.id = r.capture_id
               where c.sheet_instance_id = si.id and c.superseded_by is null and r.status = 'needs_teacher') as left
      from sheet_instance si where si.id = ${paper}::uuid),
    done as (
      select coalesce(sum(confirm_results(o.child, ${me.email}, c.id)), 0)::int as n
      from held cross join own o join capture c on c.sheet_instance_id = o.id and c.superseded_by is null
      where o.child is not null and o.left = 0)
    select o.child, o.left, (select n from done) as confirmed from own o`;
  if (!own?.child) return "no-paper";
  if (own.left > 0) return "left";
  await markWhatTrustSettles();
  revalidatePath("/children/assessments");
  revalidatePath(`/growth/${own.child}`);
  return "done";
}
