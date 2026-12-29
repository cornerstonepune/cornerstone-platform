"use server";

import { mustHold } from "@/lib/rights";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import type { Saved } from "@/components/edit-window";
import { EngineDown, engineSend } from "@/lib/engine";
import { said } from "@/lib/money-queue";
import { readWorkbook } from "@/lib/xlsx";
import { namesMayShow, school } from "@/lib/queries-coordinator";

const HERE = "/fees/bank";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Counts = { lines: number; new: number; already: number; proposed: number; out: number; out_new: number };

/** The file's text: a CSV as it is, an .xlsx's first sheet as CSV. Null when it is neither (a bank's older .xls). */
async function textOf(file: File): Promise<string | null> {
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.subarray(0, 2).toString() !== "PK") return bytes.includes(0) ? null : bytes.toString("utf8").replace(/^\uFEFF/, "");
  try {
    const rows = readWorkbook(bytes)[0]?.rows ?? [];
    return rows.map((r) => r.map((c) => `"${c.replaceAll('"', '""')}"`).join(",")).join("\n");
  } catch {
    return null;
  }
}

/** The office uploads a statement. The engine reads it; nothing is parsed here. */
export async function uploadStatement(form: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("fees");
  if (!(await namesMayShow())) redirect(HERE);
  const file = form.get("statement");
  if (!(file instanceof File) || file.size === 0) redirect(`${HERE}?said=${encodeURIComponent("Choose the statement file first. Nothing was changed.")}`);
  const text = await textOf(file);
  if (text === null) redirect(`${HERE}?said=${encodeURIComponent("This file does not open here. Download the statement as CSV, or save it as .xlsx. Nothing was changed.")}`);
  const account = String(form.get("account") ?? "");
  let words = "";
  let counts: Counts | null = null;
  try {
    const res = await engineSend("/fees/statement", { actor: me.email, file_name: file.name, text, account_id: UUID.test(account) ? account : null });
    if (res.ok) counts = (await res.json()) as Counts;
    else {
      words = await said(res);
      if (!/nothing was changed\.?$/i.test(words.trim())) words += " Nothing was changed.";
    }
  } catch (e) {
    if (!(e instanceof EngineDown)) throw e;
    words = e.message;
  }
  revalidatePath(HERE);
  redirect(counts ? `${HERE}?read=${[counts.lines, counts.new, counts.already, counts.proposed, ...(account ? [counts.out, counts.out_new] : [])].join(",")}` : `${HERE}?said=${encodeURIComponent(words)}`);
}

/** 23505 (already matched) is "already done"; P0001 (a trigger: other amount, reversed, cash) is a refused match; anything else is a fault and goes up. */
const refusal = (e: unknown): "done" | "match" => {
  const code = (e as { code?: string })?.code ?? "";
  if (code === "23505") return "done";
  if (code === "P0001") return "match";
  throw e;
};

export async function confirmMatch(form: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("fees");
  if (!(await namesMayShow())) redirect(HERE);
  const line = String(form.get("line") ?? "");
  if (!UUID.test(line)) redirect(`${HERE}?refused=done`);
  let done = false;
  let why = "done";
  try {
    const r = await sql`
      insert into fee_bank_match (tenant_id, line_id, payment_id, matched_by)
      select tenant_id, id, proposed_payment_id, ${me.email} from pii.fee_bank_line
      where id = ${line} and tenant_id = ${school()} and proposed_payment_id is not null`;
    done = r.count === 1;
  } catch (e) {
    why = refusal(e);
  }
  revalidatePath(HERE);
  redirect(done ? HERE : `${HERE}?refused=${why}`);
}

export async function setAside(form: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("fees");
  if (!(await namesMayShow())) redirect(HERE);
  const line = String(form.get("line") ?? "");
  const note = String(form.get("note") ?? "").trim();
  if (!note) redirect(`${HERE}?refused=note`);
  if (!UUID.test(line)) redirect(`${HERE}?refused=done`);
  let done = false;
  let why = "done";
  try {
    const r = await sql`
      insert into fee_bank_match (tenant_id, line_id, payment_id, note, matched_by)
      select tenant_id, id, null, ${note}, ${me.email} from pii.fee_bank_line where id = ${line} and tenant_id = ${school()}`;
    done = r.count === 1;
  } catch (e) {
    why = refusal(e);
  }
  revalidatePath(HERE);
  redirect(done ? HERE : `${HERE}?refused=${why}`);
}

/** One bank line that is several fees (ADR 0312): all of them in one go, and the database asks that they add up to it. */
export async function matchSeveral(line: string, payments: string[], aside: boolean): Promise<Saved> {
  const me = await requireStaff();
  await mustHold("fees");
  if (!(await namesMayShow())) return { ok: false, said: "This is not yours to change." };
  if (!UUID.test(line) || !payments.length || !payments.every((p) => UUID.test(p))) return { ok: false, said: "Choose the payments first. Nothing was changed." };
  try {
    const r = await sql`
      insert into fee_bank_match (tenant_id, line_id, payment_id, note, matched_by)
      select l.tenant_id, l.id, p, ${aside ? "it had been set aside" : null}, ${me.email} from pii.fee_bank_line l, unnest(${payments}::uuid[]) p
      where l.id = ${line} and l.tenant_id = ${school()}`;
    if (!r.count) return { ok: false, said: "This bank line is not here any more. Nothing was changed." };
  } catch (e) {
    if (refusal(e) === "done") return { ok: false, said: "That line, or one of the payments, is matched already. Nothing was changed." };
    return { ok: false, said: `Refused: ${(e as Error).message}. Nothing was changed.` };
  }
  revalidatePath(HERE);
  return { ok: true, said: "Matched." };
}
