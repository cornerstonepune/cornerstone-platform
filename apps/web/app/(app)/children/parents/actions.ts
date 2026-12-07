"use server";

// The four things a person does on Parents' tickets (SO-class-desk, ADR 0150 item 3): send an answer, save it as a note for
// staff, mark the ticket answered and close it, and (the coordinator and head only) put a chat with no class in a class.
// Each checks who is asking here, on the server, first (hiding a button is not the check): `requireStaff()`, then `myDesk()`
// for the labels or `every` it passes to the engine; the engine refuses a chat of another class (404) and "Put in class"
// for anyone but `every` (403). Each ends in `redirect` back to `/children/parents?t=<id>` with what happened in the address
// (`done=` or `refused=`), read by the page; never a phone or a parent's words in the address.

/** form: t (the chat id), text, and the pressed button's `as`: "send" or "note". The signer is the person's first name and,
 *  for an educator, the ticket's class words ("Asha (K2 F educator)", ADR 0150 E5), for a desk reader their role
 *  ("Asha (coordinator)"). POST /desk/chats/{t}/answer → {as, why}. */
export async function answerTicket(form: FormData): Promise<void> {
  void form;
  throw new Error("not implemented");
}

/** form: t. POST /desk/chats/{t}/close. */
export async function closeTicket(form: FormData): Promise<void> {
  void form;
  throw new Error("not implemented");
}

/** form: t, label (a class label of `myDesk().classes`). Only when `myDesk().every`; anyone else is refused here, before
 *  the engine is asked. POST /desk/chats/{t}/class with every: true. */
export async function putInClass(form: FormData): Promise<void> {
  void form;
  throw new Error("not implemented");
}
