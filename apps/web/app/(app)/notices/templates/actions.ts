"use server";

// Saving a message template (ADR 0258): only a founder (Owner) changes the words the system sends, and only to words that keep what the
// message needs and name nothing it cannot fill. A refusal comes back as words to show, never a thrown error.
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { mustHold } from "@/lib/rights";
import { problems, saveTemplate, template } from "@/lib/templates";
import { isOwner } from "../../messages/data";

export type Saved = { ok: boolean; said: string };

export async function saveWords(key: string, subject: string | null, body: string): Promise<Saved> {
  const me = await requireStaff();
  await mustHold("notices");
  if (!me.id || !(await isOwner(me.id))) return { ok: false, said: "Only a founder (Owner) changes the words the system sends." };
  const t = await template(key);
  if (!t) return { ok: false, said: "That message has no template." };
  const s = t.channel === "email" ? (subject ?? "").slice(0, 200) : null;
  const b = body.replace(/\r\n/g, "\n").slice(0, 2000);
  const why = problems(t, s, b);
  if (why.length) return { ok: false, said: why.join(" ") };
  await saveTemplate(key, s, b, me.name ?? me.email);
  revalidatePath("/notices/templates");
  return { ok: true, said: "Saved. The next message sent uses these words." };
}
