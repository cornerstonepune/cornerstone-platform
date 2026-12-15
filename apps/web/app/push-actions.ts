"use server";

// Phone alerts (ADR 0237): this device says yes or no to alerts for parent tickets. Each saves only the signed-in person's own device
// (the database's two doors check who is asking again); the browser's address and keys are all that is kept.
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";

const ADDRESS = /^https:\/\/[^\s]{8,990}$/;
const P256DH = /^[A-Za-z0-9_-]{20,200}={0,2}$/; // the database's own limits (staff_push)
const AUTH = /^[A-Za-z0-9_-]{8,100}={0,2}$/;

export async function alertsOn(endpoint: string, p256dh: string, auth: string): Promise<boolean> {
  await requireStaff();
  if (!ADDRESS.test(endpoint) || !P256DH.test(p256dh) || !AUTH.test(auth)) return false;
  await sql`select public.push_subscribe(${endpoint}, ${p256dh}, ${auth})`;
  return true;
}

export async function alertsOff(endpoint: string): Promise<void> {
  await requireStaff();
  if (!ADDRESS.test(endpoint)) return;
  await sql`select public.push_unsubscribe(${endpoint})`;
}
