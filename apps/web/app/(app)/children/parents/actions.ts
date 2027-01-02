"use server";

// The four things a person does on Parents' tickets (SO-class-desk, ADR 0150 item 3): send an answer, save it as a note for
// staff, mark the ticket answered and close it, and (the coordinator and head only) put a chat with no class in a class.
// Each checks who is asking here, on the server, first (hiding a button is not the check): `requireStaff()`, then `myDesk()`
// for the labels or `every` it passes to the engine (`every` too for a chat seen through its ticket's type, ADR 0238); the engine refuses a chat of another class (404) and "Put in class"
// for anyone but `every` (403). Each ends in `redirect` back to `/children/parents?t=<id>` with what happened in the address
// (`done=` or `refused=`), read by the page; never a phone or a parent's words in the address.

import { mustHold } from "@/lib/rights";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { myDesk, type Desk, type DeskTicket } from "@/lib/desk";
import { EngineDown, engineGet, engineSend } from "@/lib/engine";
import { feeHome } from "@/app/(app)/fees/answers";
import { sql } from "@/lib/db";
import { byType, myTickets, signedFor, TICKET_ID } from "@/lib/tickets";

const HERE = "/children/parents";

/** Which ticket (each action has already checked who is asking): the id is digits or the person goes back to the queue. */
async function ask(form: FormData) {
  const desk = await myDesk();
  const t = String(form.get("t") ?? "");
  if (!/^\d+$/.test(t)) redirect(HERE);
  return { desk, t };
}
/** The labels or `every` for the engine. `typed`: a chat the person sees through its ticket's type (ADR 0238), which the database has
 *  just said (`byType` over `my_tickets`), so the engine is asked for that one chat as `every`. */
const whose = (d: Desk, typed = false) => (d.every || typed ? { every: true } : { labels: d.classes.map((c) => c.label) });
const typedChat = async (d: Desk, t: string) => byType(await myTickets(), d).has(Number(t));
const back = (t: string, what: string): never => redirect(`${HERE}?t=${t}&${what}`);
/** The engine's answer, or null when it cannot be reached. */
const reach = async (call: () => Promise<Response>) => call().catch((e) => (e instanceof EngineDown ? null : Promise.reject(e)));
/** A refusal of the engine, as the page's `refused=`. */
const refusedBy = async (t: string, res: Response | null): Promise<never> => {
  if (!res) return back(t, "refused=down");
  if (res.status === 404) return back(t, "refused=notyours");
  if (res.status === 503) return back(t, "refused=setup");
  if (res.status === 403) return back(t, "refused=class");
  if (res.status === 422) {
    // the engine's own sentence, said back as it is (never a phone: the engine's detail is words about the chat)
    const detail = ((await res.json().catch(() => ({}))) as { detail?: unknown }).detail;
    return back(t, typeof detail === "string" && detail ? `refused=said&why=${encodeURIComponent(detail.slice(0, 200))}` : "refused=empty");
  }
  return back(t, "refused=down");
};

/** form: t (the chat id), text, and the pressed button's `as`: "send" or "note". The signer is the person's first name and,
 *  for an educator, the ticket's class words ("Asha (K2 F educator)", ADR 0150 E5), for a desk reader their role
 *  ("Asha (coordinator)"). POST /desk/chats/{t}/answer → {as, why}. */
export async function answerTicket(form: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("tickets");
  const { desk, t } = await ask(form);
  const text = String(form.get("text") ?? "").trim();
  if (!text) back(t, "refused=empty");
  const first = me.name.trim().split(/\s+/)[0];
  const typed = await typedChat(desk, t);
  let signer = typed ? `${first} (office)` : `${first} (coordinator)`;
  if (!desk.every && !typed) {
    const one = await reach(() => engineGet(`/desk/chats/${t}?labels=${desk.classes.map((c) => c.label).join(",")}&every=false`));
    if (!one?.ok) return refusedBy(t, one);
    const labels = ((await one.json()) as Pick<DeskTicket, "labels">).labels;
    const mine = desk.classes.find((c) => labels.includes(c.label)) ?? desk.classes[0];
    if (!mine) return back(t, "refused=notyours");
    signer = `${first} (${mine.name} educator)`;
  }
  const res = await reach(() => engineSend(`/desk/chats/${t}/answer`, { ...whose(desk, typed), text, note: form.get("as") === "note", signer }));
  if (!res?.ok) return refusedBy(t, res);
  const said = (await res.json()) as { as: "message" | "note"; why: string | null };
  back(t, `done=${said.as === "message" ? "sent" : `note-${said.why}`}`);
}

/** form: t. POST /desk/chats/{t}/close, signed with the person's name as an answer is (the ticket's story says who closed it). */
export async function closeTicket(form: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("tickets");
  const { desk, t } = await ask(form);
  const typed = await typedChat(desk, t);
  let signer = signedFor(me.name, desk, null);
  if (!desk.every && !typed) {
    const one = await reach(() => engineGet(`/desk/chats/${t}?labels=${desk.classes.map((c) => c.label).join(",")}&every=false`));
    if (!one?.ok) return refusedBy(t, one);
    const labels = ((await one.json()) as Pick<DeskTicket, "labels">).labels;
    signer = signedFor(me.name, desk, labels.find((l) => desk.classes.some((c) => c.label === l)) ?? null);
  }
  const res = await reach(() => engineSend(`/desk/chats/${t}/close`, { ...whose(desk, typed), signer }));
  if (!res?.ok) return refusedBy(t, res);
  back(t, "done=closed");
}

/** form: t, label (a class label of `myDesk().classes`). Only when `myDesk().every`; anyone else is refused here, before
 *  the engine is asked. POST /desk/chats/{t}/class with every: true. */
export async function putInClass(form: FormData): Promise<void> {
  await requireStaff();
  await mustHold("tickets");
  const { desk, t } = await ask(form);
  const label = String(form.get("label") ?? "");
  if (!desk.every || !desk.classes.some((c) => c.label === label)) back(t, "refused=class");
  const res = await reach(() => engineSend(`/desk/chats/${t}/class`, { every: true, label }));
  if (!res?.ok) return refusedBy(t, res);
  back(t, "done=class");
}

/** The database's own sentence about a ticket change (it raises in plain words), as the page's `refused=`. */
const ticketRefused = (t: string, e: unknown): never => {
  const err = e as { code?: string; message?: string };
  if (err?.code === "42501") return back(t, "refused=notyours");
  const said = (err?.message ?? "").replace(/^[a-z_]+:\s*/, "").trim();
  return back(t, said ? `refused=said&why=${encodeURIComponent(said.charAt(0).toUpperCase() + said.slice(1, 200))}` : "refused=down");
};

/** The ticket a form names (`ticket`, a uuid) among the ones this person may see, and who signs the change. `t` is where the page comes back to. */
async function ticketOf(form: FormData) {
  const me = await requireStaff();
  await mustHold("tickets");
  const t = String(form.get("t") ?? "");
  const id = String(form.get("ticket") ?? "");
  if (!TICKET_ID.test(id) || !/^(\d+|[0-9a-f-]{36})$/i.test(t)) redirect(HERE);
  const mine = (await myTickets()).find((x) => x.id === id);
  if (!mine) return back(t, "refused=notyours");
  return { t, id, signer: signedFor(me.name, await myDesk(), mine.class_label) };
}

/** form: ticket, t, type (a ticket type's code). `ticket_set_type`: sorts the ticket; the type's level is taken only if higher. */
export async function setTicketType(form: FormData): Promise<void> {
  await requireStaff();
  await mustHold("tickets");
  const { t, id, signer } = await ticketOf(form);
  try {
    await sql`select public.ticket_set_type(${id}::uuid, ${String(form.get("type") ?? "")}, ${signer})`;
  } catch (e) {
    return ticketRefused(t, e);
  }
  back(t, "done=typed");
}

/** form: ticket, t, level (1-4), note. `ticket_set_level`: raises or lowers; lowering asks the reason (the database refuses without it,
 *  and so does this, before asking). */
export async function setTicketLevel(form: FormData): Promise<void> {
  await requireStaff();
  await mustHold("tickets");
  const { t, id, signer } = await ticketOf(form);
  const level = Number(form.get("level"));
  const note = String(form.get("note") ?? "").trim();
  try {
    await sql`select public.ticket_set_level(${id}::uuid, ${level}, ${signer}, ${note || null})`;
  } catch (e) {
    return ticketRefused(t, e);
  }
  back(t, "done=level");
}

/** form: ticket, t, note. `ticket_close`: closes an open WhatsApp ticket whose chat the desk no longer lists (deleted or moved in
 *  Chatwoot), with the person's reason; the page offers it only for such a ticket. A chat on the desk closes through the desk. */
export async function closeLostTicket(form: FormData): Promise<void> {
  await requireStaff();
  await mustHold("tickets");
  const { t, id, signer } = await ticketOf(form);
  const note = String(form.get("note") ?? "").trim();
  if (!note) return back(t, "refused=said&why=" + encodeURIComponent("Say why the ticket closes."));
  // only a ticket whose chat the desk cannot find: a chat still on the desk (in any class) is answered and closed there
  const conv = (await myTickets()).find((x) => x.id === id)?.conversation;
  if (conv != null) {
    const there = await reach(() => engineGet(`/desk/chats/${conv}?labels=&every=true`));
    if (!there) return back(t, "refused=down");
    if (there.ok) return back(t, "refused=said&why=" + encodeURIComponent("This chat is on the WhatsApp desk: answer or close it there."));
  }
  try {
    await sql`select public.ticket_close(${id}::uuid, ${signer}, ${note})`;
  } catch (e) {
    return ticketRefused(t, e);
  }
  redirect(`${HERE}?done=closed`);
}

/** form: ticket, t, answer, and `from` when it was answered on the family's own page (ADR 0334), which says so there. A parent's form (ADR 0273) is answered here, by anyone who sees its ticket (`pii.ticket_form_answer`): the
 *  answer shows on the parent's Messages page and the ticket closes. Empty words → `refused=empty`; answered already or not this
 *  person's to see → `refused=notyours`. */
export async function answerForm(form: FormData): Promise<void> {
  await requireStaff();
  await mustHold("tickets");
  const { t, id, signer } = await ticketOf(form);
  const answer = String(form.get("answer") ?? "").slice(0, 2000).trim();
  const home = feeHome(String(form.get("from") ?? ""));
  if (!answer) return home ? redirect(`${home}&answer=empty`) : back(t, "refused=empty");
  const [row] = await sql<{ ok: boolean }[]>`select pii.ticket_form_answer(${id}::uuid, ${answer}, ${signer}) as ok`;
  if (!row?.ok) return home ? redirect(`${home}&answer=done`) : back(t, "refused=notyours");
  redirect(home ? `${home}&answer=sent` : `${HERE}?done=closed`);
}
