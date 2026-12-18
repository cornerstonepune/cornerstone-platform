"use server";

import { mustHold } from "@/lib/rights";
import { requireStaff } from "@/lib/auth";
import { mustBeOn } from "@/lib/curriculum-screens";
import { engineSendWithin } from "@/lib/engine";

// Ask AI to change an objective (ADR 0254): the educator's words go to the engine, which answers with proposed new words and why.
// Nothing is saved here: "Use these words" saves through saveObjective (actions.ts), as a hand edit.
export type Asked = { title: string; why: string; before: string } | { error: string } | null;

const CODE = /^[A-Za-z0-9._#-]+$/;
// A model answer can take longer than the engine's usual 30 s (live, 17 Dec: several asks gave up at 30 s).
const ASK_WAIT_MS = 90_000;

export async function askObjective(_: Asked, form: FormData): Promise<Asked> {
  const me = await requireStaff();
  await mustHold("curriculum");
  await mustBeOn(me.email);
  const code = String(form.get("code") ?? "");
  const ask = String(form.get("ask") ?? "").trim();
  if (!CODE.test(code)) return { error: "That objective could not be read." };
  if (!ask) return { error: "Say what should change." };
  let res: Response;
  try {
    res = await engineSendWithin("/curriculum/edit/objective/suggest", { actor: me.email, code, ask }, ASK_WAIT_MS);
  } catch (e) {
    return { error: `${e instanceof Error ? e.message : "The engine could not be reached."} Or edit the words by hand below.` };
  }
  const body = (await res.json().catch(() => ({}))) as { title?: string; why?: string; before?: string; detail?: string };
  if (!res.ok || !body.title) return { error: body.detail ?? "The AI could not answer just now. Edit the words by hand below." };
  return { title: body.title, why: body.why ?? "", before: body.before ?? "" };
}
