"use server";

import { mustHold } from "@/lib/rights";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { deciding, mustSee } from "@/lib/decides";
import { sees } from "@/lib/reach";
import { sql } from "@/lib/db";
import { EngineDown, engineSend, uploadTicket } from "@/lib/engine";
import { requireStaff } from "@/lib/auth";
import { readStamp } from "@/lib/queries-upload";

const UUID = /^[0-9a-f-]{36}$/;
const BOARD = "/children/assessments";

/** Back to where the scan was put in (page charter B6: the board with an assessment's Upload tab open, or the assessment's own page),
 *  with what the engine said: an address outside the Assessments board is never followed. */
function back(from: FormDataEntryValue | null, said: Record<string, string | number> = {}): string {
  const at = new URL(String(from ?? BOARD), "http://site");
  const url = at.origin === "http://site" && (at.pathname === BOARD || at.pathname.startsWith(`${BOARD}/`)) ? at : new URL(BOARD, "http://site");
  for (const k of ["read", "why", "pages"]) url.searchParams.delete(k);
  for (const [k, v] of Object.entries(said)) if (v === "") url.searchParams.delete(k); else url.searchParams.set(k, String(v));
  return `${url.pathname}${url.search}#read-scan`;
}

/** A scan, by its Drive link, read without anyone at a terminal (N8, `POST /read/file`).
 *
 * The link is all that travels: the engine fetches the file into its own inbox, sorts the pages by
 * the code on each and reads every box on every copy printed for a child, after it has answered —
 * the papers appear on the board as they are read. The engine says in words why it will not take a
 * link, and that is what the person sees. */
export async function readScan(formData: FormData): Promise<void> {
  await mustHold("assessments");
  const me = await deciding("papers");
  const from = formData.get("from");
  const url = String(formData.get("url") ?? "")
    .trim()
    .slice(0, 400);
  if (!/^https:\/\/drive\.google\.com\//.test(url)) redirect(back(from, { read: "not-a-link" }));
  try {
    const res = await engineSend("/read/file", { url, actor: me.email });
    if (!res.ok) {
      const why = ((await res.json().catch(() => ({}))) as { detail?: string }).detail ?? "";
      redirect(back(from, { read: "refused", why: why.slice(0, 200) }));
    }
    const { pages } = (await res.json()) as { pages: number };
    revalidatePath(BOARD, "layout");
    redirect(back(from, { read: "started", pages: Number(pages) || 0 }));
  } catch (e) {
    if (!(e instanceof EngineDown)) throw e;
    redirect(back(from, { read: "engine" }));
  }
}

/** A person says whose a page with no code is (goals/ux9a-no-guessed-pages.yaml, `POST /read/run/{id}/page`): the
 *  engine keeps their word on the file's run and reads the file again, the page as that child's. Until then the page is
 *  read as nobody's — the engine never guesses a page's child. The engine says in words why it will not. */
export async function givePage(formData: FormData): Promise<void> {
  await mustHold("assessments");
  const me = await deciding("papers");
  const from = formData.get("from");
  const run = String(formData.get("run") ?? "");
  const child = String(formData.get("child") ?? "");
  const n = Number(formData.get("page"));
  if (!UUID.test(run) || !UUID.test(child) || !Number.isInteger(n) || n < 1) redirect(back(from));
  // a page of a file the person put in, or given to a child they see
  if (!(await sees(me, [{ run }])) && !(await sees(me, [{ child }]))) redirect("/refused?kind=papers&paper=1");
  try {
    const res = await engineSend(`/read/run/${run}/page`, { page: n, child_id: child, by: me.email });
    if (!res.ok) {
      const why = ((await res.json().catch(() => ({}))) as { detail?: string }).detail ?? "";
      redirect(back(from, { read: "refused", why: why.slice(0, 200) }));
    }
  } catch (e) {
    if (!(e instanceof EngineDown)) throw e;
    redirect(back(from, { read: "engine" }));
  }
  revalidatePath(BOARD, "layout");
  redirect(back(from, { read: "given", pages: n }));
}

/** A person says which page of a child's paper each photo is, where the engine could not tell them apart (ADR 0226,
 *  `POST /read/run/{id}/order`): the engine keeps their word on the file's run and reads the file again with the pages where
 *  they said. Open to whoever put the file in or sees that child, as giving a page is. */
export async function orderPages(formData: FormData): Promise<void> {
  await mustHold("assessments");
  const me = await deciding("papers");
  const from = formData.get("from");
  const run = String(formData.get("run") ?? "");
  const code = String(formData.get("code") ?? "");
  if (!UUID.test(run) || !/^[A-Za-z0-9-]{1,20}$/.test(code)) redirect(back(from));
  const pages: Record<string, number> = {};
  for (const [k, v] of formData.entries()) {
    const m = /^p(\d{1,3})$/.exec(k);
    if (m && /^\d{1,2}$/.test(String(v))) pages[m[1]] = Number(v);
  }
  if (!Object.values(pages).some((p) => p > 0)) redirect(back(from, { read: "refused", why: "Pick the page number for at least one photo." }));
  // the child the paper is, as the run keeps it: never a child the form names
  const [copy] = await sql<{ child: string | null }[]>`
    select c ->> 'child_id' as child from flow_run r, jsonb_array_elements(coalesce(r.result -> 'copies', '[]'::jsonb)) c
    where r.id = ${run} and r.flow = 'read-scan' and c ->> 'code' = ${code} limit 1`;
  if (!(await sees(me, [{ run }])) && !(copy?.child && (await sees(me, [{ child: copy.child }])))) redirect("/refused?kind=papers&paper=1");
  try {
    const res = await engineSend(`/read/run/${run}/order`, { code, pages, by: me.email });
    if (!res.ok) {
      const why = ((await res.json().catch(() => ({}))) as { detail?: string }).detail ?? "";
      redirect(back(from, { read: "refused", why: why.slice(0, 200) }));
    }
  } catch (e) {
    if (!(e instanceof EngineDown)) throw e;
    redirect(back(from, { read: "engine" }));
  }
  revalidatePath(BOARD, "layout");
  redirect(back(from, { read: "ordered" }));
}

/** A person's word on a waiting page of Upload papers (ADR 0184, `POST /read/run/{id}/page`): a code they read on it, the code of the
 *  copy they picked, or "not a paper page". The engine checks the code against every code the school printed and says in words why not. */
export async function placePage(formData: FormData): Promise<void> {
  await mustHold("assessments");
  const me = await deciding("papers");
  const from = formData.get("from") ?? "/children/assessments/upload";
  const run = String(formData.get("run") ?? "");
  const n = Number(formData.get("page"));
  const how = String(formData.get("how") ?? "");
  if (!UUID.test(run) || !Number.isInteger(n) || n < 1 || !["code", "copy", "skip"].includes(how)) redirect(back(from));
  if (!(await sees(me, [{ run }]))) redirect("/refused?kind=papers&paper=1");
  const code = String(formData.get(how === "copy" ? "copy" : "code") ?? "").trim();
  if (how !== "skip" && (!code || code.length > 20))
    redirect(back(from, { read: "refused", place: `${run}:${n}`, why: how === "copy" ? "Choose the child first." : "Type the code printed at the top of the page." }));
  try {
    const res = await engineSend(`/read/run/${run}/page`, how === "skip" ? { page: n, by: me.email, skip: true } : { page: n, by: me.email, code });
    if (!res.ok) {
      const why = ((await res.json().catch(() => ({}))) as { detail?: string }).detail ?? "";
      redirect(back(from, { read: "refused", place: `${run}:${n}`, why: why.slice(0, 200) }));
    }
  } catch (e) {
    if (!(e instanceof EngineDown)) throw e;
    redirect(back(from, { read: "engine" }));
  }
  revalidatePath(BOARD, "layout");
  redirect(back(from, { read: how === "skip" ? "aside" : "placed", pages: n, place: "" }));
}

/** A file already sent, read afresh (goals/ck2-photograph-is-its-page.yaml, `POST /read/run/{id}/again`): the engine reads
 *  every copy no person has worked on anew and supersedes only those readings; a person's checks stay. It takes no link
 *  — the file is the one the engine keeps — and says in words why it will not (still being read, no longer kept). */
export async function readAgain(formData: FormData): Promise<void> {
  await mustHold("assessments");
  const me = await deciding("papers");
  const from = formData.get("from");
  const run = String(formData.get("run") ?? "");
  if (!UUID.test(run)) redirect(back(from));
  await mustSee(me, "papers", [{ run }]);
  try {
    const res = await engineSend(`/read/run/${run}/again`, { by: me.email });
    if (!res.ok) {
      const why = ((await res.json().catch(() => ({}))) as { detail?: string }).detail ?? "";
      redirect(back(from, { read: "refused", why: why.slice(0, 200) }));
    }
    const { pages } = (await res.json()) as { pages: number };
    revalidatePath(BOARD, "layout");
    redirect(back(from, { read: "again", pages: Number(pages) || 0 }));
  } catch (e) {
    if (!(e instanceof EngineDown)) throw e;
    redirect(back(from, { read: "engine" }));
  }
}

/** Leave to send scans from this page straight to the engine (N8, `POST /read/upload`, ADR 0092): where to, and a
 *  token for this person that lives half an hour — asked for as each batch of files starts, so a page left open all
 *  morning still sends. Only someone who may put papers in is given one. */
export async function scanTicket(): Promise<{ url: string; token: string } | null> {
  await mustHold("assessments");
  const me = await deciding("papers");
  return uploadTicket(me.email);
}

/** Whether the files being read have moved on (`readStamp`): what a page waiting on a reading asks every few seconds, in place of
 *  drawing itself again each time. */
export async function readingNow(): Promise<{ stamp: string; running: boolean }> {
  await mustHold("assessments");
  return readStamp(await requireStaff());
}

