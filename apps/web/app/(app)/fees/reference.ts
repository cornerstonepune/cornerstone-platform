import { sql } from "@/lib/db";
import { school } from "@/lib/queries-coordinator";

/** Which of these families' bank references (as `refKey`) already stand on a payment of another family (ADR 0304), trimmed and in any case: a payment
 *  that is not a reversal, not reversed, not brought forward. Cheque numbers repeat between banks, so only a transfer is asked about. */
export async function takenElsewhere(rows: { family: string; reference: string }[], q: typeof sql = sql): Promise<string[]> {
  const got = await q<{ key: string }[]>`
    select distinct x.family || '|' || upper(btrim(x.reference)) as key
    from jsonb_to_recordset(${JSON.stringify(rows)}::text::jsonb) as x(family text, reference text)
    join fee_payment p on p.tenant_id = ${school()} and p.family_id::text <> x.family and p.reverses is null and p.route <> 'brought_forward'
      and upper(btrim(p.reference)) = upper(btrim(x.reference))
      and not exists (select 1 from fee_payment r where r.reverses = p.id)
    where btrim(coalesce(x.reference, '')) <> ''`;
  return got.map((r) => r.key);
}
