// Check-in (ADR 0239): the signed-in person's check-in today and whether they are on the school's Wi-Fi. The site sees the
// school's Wi-Fi only as the internet address a request comes from (the browser cannot read a network's name), so the address
// is read here from the request and handed to the database, which keeps the school's list (config `staff.school_networks`).
import { headers } from "next/headers";
import { sql } from "@/lib/db";

export type CheckIn = { at: Date | null; how: "wifi" | "button" | null; atSchool: boolean };

/** The address the request came from: the first of `x-forwarded-for` (Vercel's), else `x-real-ip`; "" when neither says. */
export async function requestAddress(): Promise<string> {
  const h = await headers();
  const first = (h.get("x-forwarded-for") ?? "").split(",")[0].trim();
  return (first || h.get("x-real-ip") || "").slice(0, 64);
}

/** Null when the database cannot say (the table is not there yet, or the read failed): the page then shows no check-in. */
export async function myCheckIn(): Promise<CheckIn | null> {
  try {
    const [r] = await sql<{ at: Date | null; how: "wifi" | "button" | null; at_school: boolean }[]>`select at, how, at_school from public.my_checkin(${await requestAddress()})`;
    return r ? { at: r.at, how: r.how, atSchool: r.at_school } : null;
  } catch {
    return null;
  }
}
