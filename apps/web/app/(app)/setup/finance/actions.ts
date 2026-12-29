"use server";

// Finance setup's saves (ADR 0281). Each checks the right here and is refused again by its door in the database unless the person is a founder.
import { revalidatePath } from "next/cache";
import type { Saved } from "@/components/edit-window";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { mustHold } from "@/lib/rights";
import { refusal } from "@/lib/work";
import type { Basis, Business, Item } from "./words";

async function kept(write: () => Promise<unknown>): Promise<Saved> {
  try {
    await write();
  } catch (e) {
    return { ok: false, said: refusal(e) };
  }
  revalidatePath("/setup/finance");
  return { ok: true, said: "Saved." };
}

/** An entity added (`id` null) or renamed. */
export async function saveEntity(id: string | null, name: string, why: string): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  return kept(() => sql`select public.finance_entity_save(${id}::uuid, ${name}, ${why})`);
}

/** The entity a business belongs to and whether what it sells is taxable. */
export async function saveBusiness(code: Business, entity: string, taxable: boolean, why: string): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  return kept(() => sql`select public.finance_business_save(${code}, ${entity || null}::uuid, ${taxable}, ${why})`);
}

/** How shared costs are split from a month: a percent for each business, 100 in all. */
export async function setSplit(basis: Basis, from: string, percent: Record<string, number>, why: string): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  if (!/^\d{4}-\d{2}$/.test(from)) return { ok: false, said: "Choose the month it starts." };
  return kept(() => sql`select public.finance_split_set(${basis}, ${`${from}-01`}::date, ${sql.json(percent)}, ${why})`);
}

/** A switch on or off for an entity from a month ("YYYY-MM"). */
export async function setSwitch(entity: string, item: Item, on: boolean, from: string, registration: string, why: string): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  if (!/^\d{4}-\d{2}$/.test(from)) return { ok: false, said: "Choose the month it changes from." };
  return kept(() => sql`select public.finance_switch_set(${entity}::uuid, ${item}, ${on}, ${`${from}-01`}::date, ${registration}, ${why})`);
}

/** A bank account added (`id` null) or changed: its name, last four digits and company (ADR 0310). */
export async function saveBank(id: string | null, name: string, last4: string, entity: string, why: string): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  return kept(() => sql`select public.finance_bank_account_save(${id}::uuid, ${name}, ${last4}, ${entity || null}::uuid, ${why})`);
}
