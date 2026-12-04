import { revalidatePath } from "next/cache";
import type { Session } from "./auth";
import { sql } from "./db";
import { markWhatTrustSettles } from "./engine";

/** One paper signed off: every answer on it becomes evidence in the signer's name. The one sign-off, behind the assessment's "Sign it off"
 *  form and the paper's "All correct" button (both have checked first that the person may decide it and sees the paper). Never while an
 *  answer is left for a person to judge (`left`); a copy that is no child's is no paper to sign (`no-paper`). */
export async function signPaperOff(me: Pick<Session, "email">, paper: string): Promise<"done" | "left" | "no-paper"> {
  const [own] = await sql<{ child: string | null; left: number }[]>`
    select si.child_id as child,
           (select count(*)::int from item_result r join capture c on c.id = r.capture_id
             where c.sheet_instance_id = si.id and c.superseded_by is null and r.status = 'needs_teacher') as left
    from sheet_instance si where si.id = ${paper}::uuid`;
  if (!own?.child) return "no-paper";
  if (own.left > 0) return "left";
  await sql`
    select coalesce(sum(confirm_results(${own.child}::uuid, ${me.email}, c.id)), 0)::int
      from capture c where c.sheet_instance_id = ${paper}::uuid and c.superseded_by is null`;
  await markWhatTrustSettles();
  revalidatePath("/children/assessments");
  revalidatePath(`/growth/${own.child}`);
  return "done";
}
