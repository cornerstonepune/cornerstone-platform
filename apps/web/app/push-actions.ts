"use server";

// Phone alerts (ADR 0237): this device says yes or no to alerts for parent tickets. Each saves only the signed-in person's own device
// (the database's two doors check who is asking again); the browser's address and keys are all that is kept.
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { engineSend } from "@/lib/engine";
import { mustHold } from "@/lib/rights";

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

/** Whether the school has this device for the signed-in person and it was proved by a test (ADR 0262). */
export async function deviceProved(endpoint: string): Promise<boolean> {
  await requireStaff();
  if (!ADDRESS.test(endpoint)) return false;
  const rows = await sql<{ alert_ok_at: Date | null }[]>`select alert_ok_at from public.push_device(${endpoint})`;
  return !!rows[0]?.alert_ok_at;
}

/** "Send me a test alert": a short push to the person's own devices (engine `POST /work/alerts/test`; push only). */
export async function testAlert(): Promise<{ ok: boolean; said: string }> {
  const me = await requireStaff();
  await mustHold("work");
  try {
    const r = await engineSend("/work/alerts/test", { actor: me.email });
    const body = (await r.json().catch(() => null)) as { devices?: number; sent?: number; detail?: unknown } | null;
    if (!r.ok) return { ok: false, said: typeof body?.detail === "string" ? body.detail : "The test could not be sent just now." };
    if (!body?.devices) return { ok: false, said: "No phone has alerts turned on yet." };
    if (!body.sent) return { ok: false, said: "The test was sent but no phone took it. See the fixes below." };
    return { ok: true, said: "Sent. Look at your phone." };
  } catch {
    return { ok: false, said: "The test could not be sent just now." };
  }
}

/** "It arrived": this device is proved. */
export async function alertArrived(endpoint: string): Promise<boolean> {
  await requireStaff();
  if (!ADDRESS.test(endpoint)) return false;
  const [r] = await sql<{ ok: boolean }[]>`select public.push_confirm(${endpoint}) as ok`;
  return !!r?.ok;
}
