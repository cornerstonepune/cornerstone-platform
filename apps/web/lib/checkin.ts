// Check-in (ADR 0239): the signed-in person's check-in today and whether they are on the school's Wi-Fi. The site sees the
// school's Wi-Fi only as the internet address a request comes from (the browser cannot read a network's name), so the address
// is read here from the request and handed to the database, which keeps the school's list (config `staff.school_networks`).
import { headers } from "next/headers";
import { sql } from "@/lib/db";
import { school, today } from "@/lib/queries-coordinator";

export type CheckIn = { at: Date | null; how: "wifi" | "button" | null; atSchool: boolean };

/** The address the request came from: the first of `x-forwarded-for` (Vercel's), else `x-real-ip`; "" when neither says. */
export async function requestAddress(): Promise<string> {
  const h = await headers();
  const first = (h.get("x-forwarded-for") ?? "").split(",")[0].trim();
  return (first || h.get("x-real-ip") || "").slice(0, 64);
}

/** Whether today is a school day (ADR 0271): a teaching day on the school's calendar. When the calendar holds nothing from
 *  today on (not set up that far yet), Monday to Friday. A Sunday, a Saturday or a holiday asks nobody to check in. */
export async function schoolDayToday(): Promise<boolean> {
  const [r] = await sql<{ open: boolean }[]>`
    select case
      when exists (select 1 from school_day d where d.tenant_id = ${school()} and d.on_date = ${today()} and d.kind in ('teaching', 'changed_timing')) then true
      when exists (select 1 from school_day d where d.tenant_id = ${school()} and d.on_date >= ${today()}) then false
      else extract(isodow from ${today()}) between 1 and 5
    end as open`;
  return !!r?.open;
}

/** Null when the database cannot say (the table is not there yet, or the read failed), or on a day the school is closed: the
 *  page then shows no check-in. */
export async function myCheckIn(): Promise<CheckIn | null> {
  try {
    if (!(await schoolDayToday())) return null;
    const [r] = await sql<{ at: Date | null; how: "wifi" | "button" | null; at_school: boolean }[]>`select at, how, at_school from public.my_checkin(${await requestAddress()})`;
    return r ? { at: r.at, how: r.how, atSchool: r.at_school } : null;
  } catch {
    return null;
  }
}
