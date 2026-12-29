"use server";

import { mustHold } from "@/lib/rights";
import { feeHome } from "../answers";
import { takenElsewhere } from "../reference";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { forChoice } from "@/lib/fee-services";
import { sql, together } from "@/lib/db";
import { namesMayShow, school, today } from "@/lib/queries-coordinator";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

// Money is never edited: every action adds one line, and the database refuses the rest (a second reversal, a second mark on a cheque).
// Checked here, on the server, first: hiding the button is not the check.
async function start(form: FormData, me: Awaited<ReturnType<typeof requireStaff>>) {
  const family = text(form, "family");
  const id = text(form, "id");
  if (!(await namesMayShow()) || !UUID.test(family)) redirect("/fees");
  // the desk's drawer sends its own address as `from`, so the answer comes back to the drawer; only a fee page or a family's own page is taken
  const from = text(form, "from");
  if (!UUID.test(id)) redirect(feeHome(from) ?? `/fees/${family}`);
  // the family page comes back on the year of the line acted on, not the newest year
  const [line] = await sql<{ year: string }[]>`
    select p.year_label as year from fee_charge c join fee_plan p on p.id = c.plan_id where c.id = ${id} and c.family_id = ${family} and c.tenant_id = ${school()}`;
  const back = feeHome(from) ?? `/fees/${family}${line ? `?year=${encodeURIComponent(line.year)}` : ""}`;
  return { me, id, back, family };
}

const to = (back: string, said: string) => `${back}${back.includes("?") ? "&" : "?"}${said}`;

/** Add the insert; a refusal by the database (already reversed, already marked) comes back as `refused=done`, a line that is not this family's as `refused=gone`. */
async function finish(back: string, add: () => PromiseLike<{ count: number }>, said: string): Promise<never> {
  let added = 0;
  try {
    added = (await add()).count;
  } catch (e) {
    const code = (e as { code?: unknown } | null)?.code;
    if (typeof code === "string" && (code.startsWith("23") || code === "P0001")) redirect(to(back, "refused=done"));
    throw e;
  }
  if (added === 0) redirect(to(back, "refused=gone"));
  revalidatePath("/fees", "layout");
  return redirect(to(back, said));
}

/** The payment and every other part of the same transfer (ADR 0296): it came in as one, so it is reversed, corrected, cleared or bounced as one.
 *  A part reversed on its own already is passed over; the one asked for never is, so the database still refuses it a second time. */
const OF = (id: string) => sql`coalesce(o.part_of, o.id) = (select coalesce(w.part_of, w.id) from fee_payment w where w.id = ${id})
  and (o.id = ${id} or not exists (select 1 from fee_payment x where x.reverses = o.id))`;

/** The office reverses a payment, with a note saying why. */
export async function reversePayment(form: FormData): Promise<void> {
  const { me, id, back, family } = await start(form, await requireStaff());
  await mustHold("fees");
  const note = text(form, "note");
  if (!note) redirect(to(back, "refused=note"));
  await finish(
    back,
    () => sql`
      insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, bank, reverses, note, recorded_by)
      select tenant_id, family_id, -amount, ${today()}, route, reference, bank, id, ${note}::text, ${me.email}::text
      from fee_payment o where ${OF(id)} and tenant_id = ${school()} and family_id = ${family}`,
    "done=reversed",
  );
}

/** The office corrects a payment (ADR 0185 item 14): in one transaction the old payment is reversed, then the fixed one is recorded, on
 *  this family or the one it belongs to. The reversal goes first so the new payment's receipt is worked out on the corrected balance. */
export async function correctPayment(form: FormData): Promise<void> {
  const { me, id, back, family } = await start(form, await requireStaff());
  await mustHold("fees");
  const note = text(form, "note");
  if (!note) redirect(to(back, "refused=note"));
  const target = text(form, "to_family");
  const amount = text(form, "amount").replace(/[,\s]/g, "");
  const paidOn = text(form, "paid_on");
  const route = text(form, "route");
  const reference = text(form, "reference");
  const bank = text(form, "bank");
  const forYear = text(form, "for_year");
  if (!UUID.test(target) || !/^\d{1,8}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(paidOn)
      || !["transfer", "cheque", "cash"].includes(route) || !reference) redirect(to(back, "refused=payment"));
  const [there] = await sql`select 1 from family where id = ${target} and tenant_id = ${school()}`;
  if (!there) redirect(to(back, "refused=gone"));
  // a new bank reference may not be another family's (ADR 0304); one that stays as it was saved was settled then
  const [was] = await sql<{ reference: string }[]>`select upper(btrim(coalesce(reference, ''))) as reference from fee_payment where id = ${id} and family_id = ${family} and tenant_id = ${school()}`;
  if (route === "transfer" && was?.reference !== reference.toUpperCase() && (await takenElsewhere([{ family: target, reference }])).length) redirect(to(back, "refused=fixtwin"));
  let plan: string | null = null;
  const { covers, year } = forChoice(forYear); // what the money is for (ADR 0296)
  if (year) {
    const [p] = await sql<{ id: string }[]>`select id::text from fee_plan where year_label = ${year} and tenant_id = ${school()}`;
    if (!p) redirect(to(back, "refused=payment"));
    plan = p.id;
  }
  await finish(
    back,
    () =>
      together(async (tx) => {
        const [old] = await tx<{ on: string }[]>`
          insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, bank, reverses, note, recorded_by)
          select tenant_id, family_id, -amount, ${today()}, route, reference, bank, id, ${`Corrected: ${note}`}::text, ${me.email}::text
          from fee_payment o where ${OF(id)} and tenant_id = ${school()} and family_id = ${family} and reverses is null and route <> 'brought_forward'
          returning (select o.paid_on::text from fee_payment o where o.id = ${id}) as on`;
        if (!old) return { count: 0 };
        const [added] = await tx<{ id: string | null }[]>`
          select fee_payment_add(${school()}, ${target}, ${amount}, ${paidOn}, ${route}, ${reference || null}, ${bank || null},
                                 ${`Corrects the payment of ${old.on}: ${note}`}, ${me.email}, ${plan}, ${covers})::text as id`;
        // a family that is not this school's: nothing of the two is kept
        if (!added?.id) throw Object.assign(new Error("not this school's family"), { code: "P0001" });
        return { count: 1 };
      }),
    "done=corrected",
  );
}

/** The office reverses a charge, with a note saying why. */
export async function reverseCharge(form: FormData): Promise<void> {
  const { me, id, back, family } = await start(form, await requireStaff());
  await mustHold("fees");
  const note = text(form, "note");
  if (!note) redirect(to(back, "refused=note"));
  await finish(
    back,
    () => sql`
      insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on, reverses, note, recorded_by)
      select tenant_id, plan_id, family_id, child_id, 'reversal', 'Reversal: ' || label, -amount, due_on, id, ${note}::text, ${me.email}::text
      from fee_charge where id = ${id} and tenant_id = ${school()} and family_id = ${family}`,
    "done=reversed",
  );
}

/** The office marks a cheque cleared or bounced. A bounce is reversed in the database, so the amount is read here first to say it. */
export async function markCheque(form: FormData): Promise<void> {
  const { me, id, back, family } = await start(form, await requireStaff());
  await mustHold("fees");
  const event = text(form, "event");
  if (event !== "cleared" && event !== "bounced") redirect(back);
  const [p] = await sql<{ amount: string }[]>`select fee_transfer_amount(coalesce(part_of, id))::text as amount from fee_payment where id = ${id} and tenant_id = ${school()} and family_id = ${family} and route = 'cheque'`;
  if (!p) redirect(back);
  await finish(
    back,
    () => sql`
      insert into fee_cheque_event (tenant_id, payment_id, event, on_date, recorded_by)
      select tenant_id, id, ${event}, ${today()}, ${me.email} from fee_payment o where ${OF(id)} and tenant_id = ${school()} and family_id = ${family} and reverses is null`,
    event === "bounced" ? `done=bounced&amount=${encodeURIComponent(p.amount)}` : "done=cleared",
  );
}

/** A holder of "Agreed fees" corrects a charge: the database reverses the line and adds the new amount in one go (fee_correct_charge), with a note saying why. */
export async function correctCharge(form: FormData): Promise<void> {
  const { me, id, back, family } = await start(form, await requireStaff());
  await mustHold("fees");
  await mustHold("fee_terms"); // a fee away from the plan's is the founders' (Nimish 14 Dec, ADR 0228 amendment)
  const note = text(form, "note");
  if (!note) redirect(to(back, "refused=note"));
  const amount = text(form, "amount").replace(/[,\s]/g, "");
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) redirect(to(back, "refused=newamount"));
  await finish(
    back,
    async () => {
      await sql`select fee_correct_charge(${school()}, ${family}, ${id}, ${amount}, ${note}, ${me.email})`;
      return { count: 1 };
    },
    "done=corrected",
  );
}

/** The office marks a check done, with a note saying what was checked. */
export async function settleCheck(form: FormData): Promise<void> {
  const { me, id, back, family } = await start(form, await requireStaff());
  await mustHold("fees");
  const note = text(form, "note");
  if (!note) redirect(to(back, "refused=note"));
  let settled = 0;
  try {
    settled = (await sql`update fee_check set settled_at = now(), settled_by = ${me.email}, settle_note = ${note} where id = ${id} and family_id = ${family} and tenant_id = ${school()} and settled_at is null`).count;
  } catch (e) {
    const code = (e as { code?: unknown } | null)?.code;
    if (typeof code === "string" && (code.startsWith("23") || code === "P0001")) redirect(to(back, "refused=done"));
    throw e;
  }
  if (settled === 0) redirect(to(back, "refused=done"));
  revalidatePath("/fees", "layout");
  redirect(to(back, "done=checked"));
}

// The database's refusals of an agreed fee (public.fee_agree), each to the short code the drawer words; anything else is "agree"
const AGREE_REFUSED: [RegExp, string][] = [
  [/add up to/, "agreesum"],
  [/due after today/, "agreedate"],
  [/paid more than the agreed fee/, "agreerefund"],
  [/paid the year in full/, "agreeinfull"],
  [/not charged for this child/, "agreenotcharged"],
  [/year the school computes/, "agreeyear"],
  [/says why/, "note"],
];

/** Nimish or Akanksha set a child's agreed fee for a year and its own instalments (ADR 0228): the right `fee_terms` and the database's
 *  `fee_agree`, which reverses the child's instalments still to come and the sibling benefit and charges the new ones, in one
 *  transaction. Lines already due stay as they are. A refusal comes back by its code; nothing is written. */
export async function agreeFee(form: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("fees");
  await mustHold("fee_terms");
  const family = text(form, "family");
  const child = text(form, "child");
  const from = text(form, "from");
  if (!(await namesMayShow()) || !UUID.test(family) || !UUID.test(child) || !feeHome(from)) redirect("/fees");
  const year = text(form, "year");
  const agreed = text(form, "agreed").replace(/[,\s]/g, "");
  const why = text(form, "note");
  if (!why) redirect(to(from, "refused=note"));
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(agreed) || Number(agreed) <= 0) redirect(to(from, "refused=newamount"));
  let lines: { label: string; due_on: string; amount: string }[];
  try {
    const raw = JSON.parse(text(form, "lines")) as unknown;
    if (!Array.isArray(raw) || raw.length > 24) throw new Error("lines");
    lines = raw.map((l: { label?: unknown; due_on?: unknown; amount?: unknown }) => {
      const amount = String(l.amount ?? "").replace(/[,\s]/g, "");
      const due = String(l.due_on ?? "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || !/^\d{1,8}(\.\d{1,2})?$/.test(amount)) throw new Error("line");
      return { label: String(l.label ?? "").trim().slice(0, 80), due_on: due, amount };
    });
  } catch {
    return redirect(to(from, "refused=agree"));
  }
  try {
    await sql`select public.fee_agree(${family}, ${child}, ${year}, ${agreed}, ${why}, ${sql.json(lines)}, ${me.name || me.email})`;
  } catch (e) {
    const err = e as { code?: unknown; message?: unknown } | null;
    if (err?.code === "P0001") {
      const msg = String(err.message ?? "");
      redirect(to(from, `refused=${AGREE_REFUSED.find(([re]) => re.test(msg))?.[1] ?? "agree"}`));
    }
    throw e;
  }
  revalidatePath("/fees", "layout");
  redirect(to(from, "done=agreed"));
}
