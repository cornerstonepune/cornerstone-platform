"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { engineSend } from "@/lib/engine";
import { mustHold } from "@/lib/rights";

// Start a curriculum (#1397, ADR 0211, drawing s2): the choice goes to the engine's `POST /studio/builds`, which checks the `curriculum` right
// again, prices steps 3 to 5 and refuses past any campaign's cap before anything is made, then makes the curriculum and runs steps 3 to 5 in
// the background, stopping at gate 1. The person lands on the new curriculum's run view.
const said = (form: FormData, k: string) => String(form.get(k) ?? "");
const HERE = "/setup/curriculum/studio/start";

/** The strands ticked; none when every strand is (the whole framework, as a start with no strands chosen). */
function ticked(form: FormData): string[] {
  const strands = form.getAll("strands").map(String);
  const every = form.getAll("every").map(String);
  return every.length && every.every((s) => strands.includes(s)) ? [] : strands;
}

/** Price the ticked strands: the page again, with the choice in its address. */
export async function priceStrands(form: FormData): Promise<void> {
  await mustHold("curriculum");
  await requireStaff();
  const q = new URLSearchParams({ subject: said(form, "subject"), grade: said(form, "grade"), source: said(form, "source"), framework: said(form, "framework") });
  for (const s of ticked(form)) q.append("strands", s);
  redirect(`${HERE}?${q}`);
}

export async function startCurriculum(form: FormData): Promise<void> {
  await mustHold("curriculum");
  const me = await requireStaff();
  const res = await engineSend("/studio/builds", {
    actor: me.email,
    subject: said(form, "subject"),
    grade: said(form, "grade"),
    source_kind: said(form, "source"),
    source_ref: said(form, "framework"),
    strands: ticked(form),
  });
  const got = (await res.json().catch(() => ({}))) as {
    build?: string;
    detail?: string;
  };
  if (!res.ok || !got.build) throw new Error(got.detail ?? "The engine did not start this curriculum.");
  revalidatePath("/setup/curriculum/studio");
  redirect(`/setup/curriculum/studio/${got.build}`);
}
