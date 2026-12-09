"use server";

import { mustHold } from "@/lib/rights";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { curriculumChanged } from "@/lib/curriculum-cache";
import { EngineDown, engineSend } from "@/lib/engine";
import { refusal } from "@/lib/timetable-rules";

// The sign-off page's two doors (#1360): one answer on one row, and the signing of a grade. The engine decides (only the maths signer; a
// second sign changes nothing) and says why when it refuses; the answer comes back in the address.
const HERE = "/setup/curriculum/sign-off";
const text = (form: FormData, k: string) => String(form.get(k) ?? "").trim();

async function done(res: Response | Error, grade: string, tab: string, fallback: string, said: (b: Record<string, number>) => string) {
  const to = (q: Record<string, string>) => redirect(`${HERE}?${new URLSearchParams({ grade, tab, ...q })}`);
  if (res instanceof Error) return to({ error: res.message });
  if (!res.ok) return to({ error: await refusal(res, fallback) });
  curriculumChanged();
  return to({ said: said((await res.json().catch(() => ({}))) as Record<string, number>) });
}

async function send(path: "/curriculum/sign-off" | "/curriculum/sign-off/answer", body: Record<string, string>): Promise<Response | Error> {
  try {
    return await engineSend(path, body as never);
  } catch (e) {
    if (e instanceof EngineDown) return e;
    throw e;
  }
}

export async function answer(form: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("curriculum");
  const grade = text(form, "grade");
  const body: Record<string, string> = { actor: me.email, grade, action: text(form, "action"), lo: text(form, "lo") };
  for (const k of ["framework", "statement", "kind"]) if (text(form, k)) body[k] = text(form, k);
  await done(await send("/curriculum/sign-off/answer", body), grade, text(form, "tab") || "needs", "That was not saved.", () => "Saved.");
}

export async function signGrade(form: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("curriculum");
  const grade = text(form, "grade");
  await done(await send("/curriculum/sign-off", { actor: me.email, grade }), grade, "needs", "That was not signed.", (b) =>
    b.changed ? `Signed: ${b.links ?? 0} Cambridge links and ${b.tags ?? 0} question tags.` : "Nothing was left to sign.",
  );
}
