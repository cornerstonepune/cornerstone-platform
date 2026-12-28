"use server";

// What a person does on /messages (ADR 0243): count who a message reaches, keep it as a draft, send it to themselves as the test, approve
// it (an Owner), stop it. Each checks the right `notices` here first; the database checks it again in each door, and approving also checks
// the role Owner there. A refusal comes back as words to show, never a thrown error.
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { engineSend } from "@/lib/engine";
import { mustHold } from "@/lib/rights";
import { audienceOf, hasOwn, strayOwn, type Audience } from "./format";

export type Said = { ok: boolean; said: string; id?: string };
export type Reach = { families: number; emails: number; phones: number; whatsapp_left: number; no_address: number };

const HERE = "/notices"; // Messages is part of Notices (ADR 0257)
const UUID = /^[0-9a-f-]{36}$/;
const MOST = 4 * 1024 * 1024 - 64 * 1024;
const TYPES: Record<string, string> = { ".pdf": "application/pdf", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png" };
const words = (e: unknown) => {
  const m = e instanceof Error ? e.message.replace(/^[a-z_]+:\s*/, "") : "";
  return m ? m.charAt(0).toUpperCase() + m.slice(1) + "." : "That was refused: nothing was changed.";
};

/** How many families, emails and WhatsApp numbers this audience reaches, and how many WhatsApp chats are left today. */
export async function reachFor(audience: Audience): Promise<Reach> {
  await requireStaff();
  await mustHold("notices");
  const [r] = await sql<Reach[]>`select * from public.message_reach(${sql.json(audienceOf(audience))})`;
  return r;
}

/** form: title, words, link, way (several), audience (JSON), file (optional). */
export async function saveDraft(f: FormData): Promise<Said> {
  await requireStaff();
  await mustHold("notices");
  const file = f.get("file");
  let name: string | null = null, mime: string | null = null, body: Buffer | null = null;
  if (file instanceof File && file.size > 0) {
    if (file.size > MOST) return { ok: false, said: "That file is over 4 MB. Save a smaller copy." };
    mime = TYPES[(/\.[a-z0-9]+$/i.exec(file.name)?.[0] ?? "").toLowerCase()] ?? null;
    if (!mime) return { ok: false, said: "Attach one PDF, JPG or PNG." };
    name = file.name.slice(-120);
    body = Buffer.from(await file.arrayBuffer());
  }
  const said = String(f.get("words") ?? "").replace(/\r\n/g, "\n"); // a form sends a line break as two characters; the counter counts one
  const stray = strayOwn(said);
  if (stray) return { ok: false, said: `${stray} would go out as typed. Use {parent} for a parent's name and {link} for their own link.` };
  // the Home page and WhatsApp show everyone the same words (ADR 0300)
  if (hasOwn(said) && f.getAll("way").some((w) => w !== "email")) return { ok: false, said: "A parent's own name and link go by email only. Pick Email alone." };
  let audience: Audience;
  try {
    audience = JSON.parse(String(f.get("audience") ?? "{}")) as Audience;
  } catch {
    return { ok: false, said: "Who it is for could not be read. Pick again." };
  }
  try {
    const [r] = await sql<{ id: string }[]>`
      select public.message_draft(${String(f.get("title") ?? "")}, ${said}, ${String(f.get("link") ?? "") || null},
        ${f.getAll("way").map(String)}::text[], ${sql.json(audienceOf(audience))}, ${name}, ${mime}, ${body})::text as id`;
    revalidatePath(HERE);
    return { ok: true, said: "Kept as a draft. Send yourself the test next.", id: r.id };
  } catch (e) {
    return { ok: false, said: words(e) };
  }
}

/** form: id, phone, email. The engine sends the draft to these two only and marks it tested when every way went. */
export async function sendTest(f: FormData): Promise<Said> {
  const me = await requireStaff();
  await mustHold("notices");
  const id = String(f.get("id") ?? "");
  if (!UUID.test(id) || !me.id) return { ok: false, said: "That message was not found." };
  const r = await engineSend(`/desk/messages/${id}/test`, { staff_id: me.id, phone: String(f.get("phone") ?? "") || null, email: String(f.get("email") ?? "") || null });
  if (!r.ok) {
    const why = await r.json().catch(() => null);
    return { ok: false, said: typeof why?.detail === "string" ? why.detail : "The engine did not answer. Nothing was sent." };
  }
  const got = (await r.json()) as { sent: Record<string, string | null>; tested: boolean };
  revalidatePath(HERE);
  const lines = Object.entries(got.sent).map(([way, why]) => `${way === "email" ? "Email" : "WhatsApp"}: ${why ?? "sent"}`);
  return { ok: got.tested, said: (got.tested ? "Test sent. Check your phone and inbox. " : "") + lines.join(". ") + "." };
}

/** form: id. An Owner sends it: Home page at once, email and WhatsApp a few each minute. */
export async function approveMessage(f: FormData): Promise<Said> {
  await requireStaff();
  await mustHold("notices");
  const id = String(f.get("id") ?? "");
  if (!UUID.test(id)) return { ok: false, said: "That message was not found." };
  try {
    const [r] = await sql<{ n: number }[]>`select public.message_approve(${id}::uuid) as n`;
    revalidatePath(HERE);
    return { ok: true, said: r.n ? `Approved. ${r.n} emails and WhatsApp messages are going out, a few each minute.` : "Approved. It is on the families' Home page." };
  } catch (e) {
    return { ok: false, said: words(e) };
  }
}

/** form: id. Nothing still waiting is sent. */
export async function stopMessage(f: FormData): Promise<Said> {
  await requireStaff();
  await mustHold("notices");
  const id = String(f.get("id") ?? "");
  if (!UUID.test(id)) return { ok: false, said: "That message was not found." };
  try {
    const [r] = await sql<{ n: number }[]>`select public.message_stop(${id}::uuid) as n`;
    revalidatePath(HERE);
    return { ok: true, said: r.n ? `Stopped. ${r.n} that were waiting will not be sent.` : "Stopped." };
  } catch (e) {
    return { ok: false, said: words(e) };
  }
}
