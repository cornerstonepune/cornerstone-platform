"use server";

import { revalidatePath } from "next/cache";
import type { Saved } from "@/components/edit-window";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { mustHold } from "@/lib/rights";
import { refusal } from "@/lib/work";
import type { Business } from "../words";

/** One charge or claim moved to another business, campus or entity, with why (the database refuses anyone but a founder). */
export async function moveLine(source: "charge" | "claim", id: string, business: Business, campus: string, entity: string, why: string): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  try {
    await sql`select public.finance_tag_set(${source}, ${id}::uuid, ${business}, ${campus || null}::uuid, ${entity || null}::uuid, ${why})`;
  } catch (e) {
    return { ok: false, said: refusal(e) };
  }
  revalidatePath("/setup/finance/books");
  return { ok: true, said: "Moved." };
}
