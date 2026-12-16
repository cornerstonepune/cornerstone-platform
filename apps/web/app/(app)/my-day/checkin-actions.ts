"use server";

// Check-in (ADR 0239): the signed-in person checks in for today, or (School setup only) names the Wi-Fi they are on as the
// school's. The database's doors check who is asking again; the address is the request's own, never one the page sends.
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import { sql } from "@/lib/db";
import { requestAddress } from "@/lib/checkin";

export async function checkIn(): Promise<{ ok: boolean }> {
  await requireStaff();
  if (!(await requireRight("today"))) return { ok: false };
  try {
    await sql`select public.staff_check_in(${await requestAddress()})`;
  } catch {
    return { ok: false };
  }
  revalidatePath("/my-day");
  return { ok: true };
}

export async function thisIsSchoolWifi(): Promise<{ ok: boolean }> {
  await requireStaff();
  if (!(await requireRight("today"))) return { ok: false };
  const ip = await requestAddress();
  if (!ip) return { ok: false };
  try {
    await sql`select public.school_network_add(${ip})`;
  } catch {
    return { ok: false };
  }
  revalidatePath("/my-day");
  return { ok: true };
}
