import { sql } from "@/lib/db";
import type { Business, Work } from "../words";

// Salaries and pay (ADR 0286), through the owners' doors: a month's payslips, everyone's salary that month, and what each entity keeps back.
export type Kept = "pf" | "esi" | "pt" | "lwf" | "tds";
export type Slip = {
  id: string; staff_id: string; name: string; active: boolean; role: string | null; entity_id: string; entity: string; business: Business; campus: string | null;
  monthly: number; days: number; unpaid_days: number; extra: number; extra_why: string | null; pay: number; kept: number; employer: number; claims: number; net: number;
  employer_pf: number; employer_esi: number; employer_lwf: number; closed: boolean; paid_on: string | null; paid_ref: string | null;
} & Record<Kept, number>;
export type Person = {
  staff_id: string; name: string; role: string | null; active: boolean; monthly: number | null; since: string | null; business: Business | null; level: Work | null; campus_id: string | null;
  entity_id: string | null; entity: string | null; why: string | null; next_monthly: number | null; next_from: string | null;
};
export type Pay = { month: string; today: string; on: Record<string, Kept[]>; staff: Person[]; slips: Slip[] };

export async function payOf(month: string | null): Promise<Pay> {
  const [r] = await sql<{ g: Pay }[]>`select public.finance_pay_get(${month ? `${month}-01` : null}::date) as g`;
  return r.g;
}
