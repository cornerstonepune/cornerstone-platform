"use server";

import { revalidatePath } from "next/cache";
import type { Saved } from "@/components/edit-window";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { mustHold } from "@/lib/rights";
import { refusal } from "@/lib/work";

/** The write, then the pages read again; the database's own founder rule answers last, and its refusal is said as it is. */
async function kept(write: () => Promise<unknown>, said: string): Promise<Saved> {
  try {
    await write();
  } catch (e) {
    return { ok: false, said: refusal(e) };
  }
  revalidatePath("/setup/finance", "layout");
  return { ok: true, said };
}

export async function setSalary(staff: string, from: string, monthly: string, business: string, campus: string, entity: string, why: string, work: string): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  return kept(() => sql`select public.finance_salary_set(${staff}::uuid, ${`${from}-01`}::date, ${monthly || null}::numeric, ${business}, ${campus || null}::uuid, ${entity || null}::uuid, ${why}, ${work || null})`, "Salary saved.");
}
export async function startPay(month: string): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  return kept(() => sql`select public.finance_pay_start(${`${month}-01`}::date)`, "The month's pay is open.");
}
export async function dropPay(month: string): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  return kept(() => sql`select public.finance_pay_drop(${`${month}-01`}::date)`, "The drafts are dropped.");
}
export async function setSlip(id: string, unpaid: string, extra: string, extraWhy: string, back: Record<string, string>): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  return kept(() => sql`select public.finance_slip_set(${id}::uuid, ${unpaid || null}::numeric, ${extra || null}::numeric, ${extraWhy || null}, ${sql.json(Object.fromEntries(Object.entries(back).filter(([, v]) => v)))})`, "Payslip saved.");
}
export async function closePay(month: string, entity: string, on: string, ref: string, total: number): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  return kept(() => sql`select public.finance_pay_close(${`${month}-01`}::date, ${entity}::uuid, ${on || null}::date, ${ref}, ${total}::numeric)`, "The month's pay is closed.");
}
