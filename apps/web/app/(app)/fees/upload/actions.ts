"use server";

import { mustHold } from "@/lib/rights";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { heldByAnother, sql, together } from "@/lib/db";
import { rupees } from "@/lib/money-format";
import { namesMayShow, school, today } from "@/lib/queries-coordinator";
import { takenElsewhere } from "../reference";
import { COLUMNS, judge, keyOf, markRepeats, readFile, twins, type Cells, type Checked, type Fam, type Raw } from "./rows";

export type CheckState = { id: string; notice?: string; rows?: Checked[]; recorded?: string[]; taken?: string[] } | null;
export type SaveState = { notice?: string; saved?: { k: number; total: string } } | null;
type Chosen = { row: number; to: string; again: boolean } & Cells;

const REFUSED = "Fees are not one of your classes: nothing was read.";
class Refused extends Error {}
const cents = (a: string) => Math.round(Number(a) * 100);

/** Everything a check needs: the school's families with a charge in any of its fee plans (this year's balances and next year's advances; children through pii.read_child, which logs who asked), and the school's today. */
async function load(actor: string) {
  const [fams, [t]] = await Promise.all([
    sql<Fam[]>`
      select f.id::text as id, f.no,
        coalesce((select json_agg(json_build_object('first', pp.first_name, 'last', pp.last_name) order by p.created_at, p.id)
                  from parent p join pii.parent pp on pp.parent_id = p.id where p.family_id = f.id), '[]') as parents,
        coalesce((select json_agg(json_build_object('first', n.first_name, 'last', n.last_name, 'grade', c.band) order by n.first_name)
                  from family_child fc join child_now c on c.id = fc.child_id cross join lateral pii.read_child(fc.child_id, ${actor}) n
                  where fc.family_id = f.id), '[]') as kids
      from family f
      where f.tenant_id = ${school()} and exists (
        select 1 from fee_charge c join fee_plan p on p.id = c.plan_id where c.family_id = f.id and p.tenant_id = ${school()})`,
    sql<{ d: string }[]>`select ${today()}::text as d`,
  ]);
  return { fams, today: t.d };
}

/** The payments already recorded for these families only (as `keyOf`): nothing of a family the file does not name leaves the database. */
async function recordedFor(q: typeof sql, families: string[]) {
  const paid = await q<{ family: string; amount: string; on: string; reference: string | null }[]>`
    select family_id::text as family, (case when reverses is null then fee_transfer_amount(id) else amount end)::text as amount, paid_on::text as on, reference from fee_payment
    where tenant_id = ${school()} and part_of is null and family_id::text = any(${[...new Set(families)]}::text[])`;
  return new Set(paid.map((p) => keyOf(p.family, { amount: p.amount, paidOn: p.on, reference: p.reference ?? "" })));
}

/** Reads the file in memory (never kept, never logged) and says what each row would be. Nothing is written. */
export async function checkFile(_prev: CheckState, form: FormData): Promise<CheckState> {
  const me = await requireStaff();
  await mustHold("fees");
  const id = crypto.randomUUID();
  if (!(await namesMayShow())) return { id, notice: REFUSED };
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { id, notice: "Choose the payments file first." };
  const read = readFile(await file.text());
  if ("refused" in read) return { id, notice: read.refused };
  const { fams, today: day } = await load(me.email);
  const judged = read.rows.map((r) => judge(r, fams, day));
  const [recorded, taken] = await Promise.all([
    recordedFor(sql, judged.flatMap((j) => j.options.map((o) => o.id))),
    takenElsewhere(judged.flatMap((j) => j.options.map((o) => ({ family: o.id, reference: j.cells.reference })))),
  ]);
  return { id, rows: markRepeats(judged, recorded), recorded: [...recorded], taken };
}

/** Checks every chosen row again, exactly as checkFile does; one that no longer passes means nothing is written. Then one insert saves them all together. */
export async function savePayments(_prev: SaveState, form: FormData): Promise<SaveState> {
  const me = await requireStaff();
  await mustHold("fees");
  if (!(await namesMayShow())) return { notice: REFUSED };
  let chosen: Chosen[] = [];
  try {
    chosen = JSON.parse(String(form.get("rows") ?? "[]"));
  } catch {}
  const text = (c: unknown) => String(c ?? "");
  chosen = (Array.isArray(chosen) ? chosen : []).slice(0, 500).map((c) => ({ ...(Object.fromEntries(COLUMNS.map((k) => [k, text(c?.[k]).trim()])) as Cells), row: Number(c?.row), to: text(c?.to), again: c?.again === true }));
  if (!chosen.length) return { notice: "Nothing was saved: no row was chosen. Check the file again." };
  const { fams, today: day } = await load(me.email);
  const seen = new Set<string>();
  const rows: { family: string; amount: string; paid_on: string; route: string; reference: string | null; bank: string | null; again: boolean }[] = [];
  for (const c of chosen) {
    const j = judge(c as Raw, fams, day);
    const no = (why: string) => ({ notice: `Nothing was saved: row ${c.row} ${why}. Check the file again.` });
    if (j.kind === "no") return no(`can't be saved (${j.why})`);
    if (!j.options.some((o) => o.id === c.to)) return no("does not go to a family it matched");
    const k = keyOf(c.to, { amount: j.amount!, paidOn: j.paidOn!, reference: c.reference });
    if (!c.again && seen.has(k)) return no("is already recorded");
    seen.add(k);
    rows.push({ family: c.to, amount: j.amount!, paid_on: j.paidOn!, route: j.route!, reference: c.reference || null, bank: c.bank || null, again: c.again });
  }
  // One transaction under a lock for the school: two people saving the same file wait their turn, and the second sees the first's rows.
  try {
    await together(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended('fee-upload:' || ${school()}::text, 0))`;
      const recorded = await recordedFor(tx, rows.map((r) => r.family));
      const again = chosen.findIndex((c, i) => !rows[i].again && recorded.has(keyOf(c.to, { amount: rows[i].amount, paidOn: rows[i].paid_on, reference: c.reference })));
      if (again >= 0) throw new Refused(`row ${chosen[again].row} is already recorded`);
      const taken = new Set(await takenElsewhere(rows.map((r) => ({ family: r.family, reference: r.reference ?? "" })), tx));
      const twin = twins(rows.map((r, i) => ({ row: i, to: r.family, route: r.route, reference: r.reference ?? "" })), taken);
      const asked = rows.findIndex((r, i) => !r.again && twin.has(i));
      if (asked >= 0) throw new Refused(`row ${chosen[asked].row} has a bank reference that is already another family's`);
      const done = await tx`
        select fee_payment_add(${school()}, x.family::uuid, x.amount, x.paid_on, x.route, x.reference, x.bank, null, ${me.email})::text as id
        from jsonb_to_recordset(${JSON.stringify(rows)}::text::jsonb) as x(family text, amount numeric, paid_on date, route text, reference text, bank text)`;
      if (done.length !== rows.length || done.some((d) => !d.id)) throw new Refused("a family went missing between the check and the save");
    });
  } catch (e) {
    if (e instanceof Refused) return { notice: `Nothing was saved: ${e.message}. Check the file again.` };
    if (heldByAnother(e)) return { notice: "Nothing was saved: someone else is saving payments. Try again in a moment." };
    // Anything else (a family that vanished between the check and the save, say): the preview stays, and nothing is logged, as an error may carry a name.
    return { notice: "Nothing was saved: something changed since the check. Check the file again." };
  }
  revalidatePath("/fees");
  return { saved: { k: rows.length, total: rupees(rows.reduce((s, r) => s + cents(r.amount), 0) / 100) } };
}
