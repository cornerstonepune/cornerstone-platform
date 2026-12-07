"use server";

import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { requireParent } from "@/lib/parent-session";

const KINDS = ["absence", "concern", "grievance"];

/** Files the form for the signed-in parent through `pii.file_parent_request(<parent id>, child, kind, words, from, to, 'page')`,
 *  or redirects back with the refusal's words; success → `/parent?sent=1`. */
export async function sendRequest(form: FormData): Promise<void> {
  const me = await requireParent();
  const text = (name: string) => String(form.get(name) ?? "").trim();
  const kind = KINDS.includes(text("kind")) ? text("kind") : "absence";
  const child = text("child") || null;
  const body = text("body").slice(0, 2000);
  const absence = kind === "absence";
  const from = absence ? text("from") || null : null;
  const to = absence ? text("to") || null : null;
  const refuse = (words: string): never => redirect(`/parent/send?kind=${kind}&refused=${encodeURIComponent(words)}`);

  if (absence && !child) refuse("Say which child will be absent: nothing was sent.");
  if (absence && (!from || !to || to < from)) refuse("Give the first and last day of the absence: nothing was sent.");
  if (!body) refuse("Write what you would like to tell us: nothing was sent.");

  let filed = false;
  try {
    await sql`select pii.file_parent_request(${me.id}, ${child}, ${kind}, ${body}, ${from}::date, ${to}::date, 'page')`;
    filed = true;
  } catch {
    // 42501 another family's child, 23514 a check; either way nothing was filed
  }
  if (!filed) refuse("That could not be sent: nothing was sent.");
  redirect("/parent?sent=1");
}
