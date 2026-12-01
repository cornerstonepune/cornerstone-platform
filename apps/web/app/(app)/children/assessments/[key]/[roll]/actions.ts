"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { deciding, mustSee } from "@/lib/decides";
import { requireStaff, type Session } from "@/lib/auth";
import { ENGINE_SLOW, EngineDown, enginePost, engineSend } from "@/lib/engine";
import { assessmentHref, paperHref } from "@/lib/assessment-ui";
import { sql } from "@/lib/db";

const UUID = /^[0-9a-f-]{36}$/;

/** A person says what the child actually wrote for ONE answer (empty: the child wrote nothing, so blank, never wrong). The
 *  engine marks it; the person's word is a new `read_correction` row beside the engine's own read, which stays as it was. */
export async function sayWhatWasWritten(f: FormData): Promise<void> {
  const me = await deciding("answers");
  const key = String(f.get("key") ?? "");
  const roll = String(f.get("roll") ?? "");
  const result = String(f.get("result_id") ?? "");
  const paper = String(f.get("paper_id") ?? "");
  const blank = f.get("blank") !== null;
  const wrote = blank ? "" : String(f.get("human_read") ?? "").trim().slice(0, 40);
  if (!UUID.test(result) || !UUID.test(paper) || !key || !roll) redirect("/children/assessments");
  await mustSee(me, "answers", [{ result }, { sheet: paper }]);
  const here = paperHref(key, roll);
  if (!blank && !wrote) redirect(`${here}?answer=${result}`);
  try {
    await enginePost("/capture/correct", { result_id: result, human_read: wrote, by: me.email });
  } catch (e) {
    if (!(e instanceof EngineDown)) throw e;
    redirect(`${here}?said=${encodeURIComponent("The engine is not answering; nothing was changed.")}`);
  }
  revalidatePath(here);
  // words the engine cannot mark (an explanation) leave the answer with the person: it stays in view, asking Right, Wrong or Blank
  const [left] = await sql<{ status: string }[]>`select status from item_result where id = ${result}::uuid`;
  redirect(left?.status === "needs_teacher" ? `${here}?answer=${result}#a-${result}` : here);
}

// ---- a copy before it prints: questions taken off or one put on, the same change made on the other copies, and the paper approved ----
// The engine holds every rule (`w2_print/edit_paper.py`, `edit_others.py`): what may change, the limits, the new code and the edit's own row. An
// edit makes the paper again with a new code; a copy is addressed by its Sr. No., so the address does not move (ADR 0131).

const QR = /^CS[0-9A-F]{6}$/;
const ITEM = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLASS_KINDS = ["practice", "assessment"];

const OLD_PAGE = "This page was opened before an update. Reload it and try again.";
/** The engine's own words for a refusal; a form it cannot read (a page left open across a release) asks for a reload, never "[object Object]". */
const said = async (res: Response) => {
  const { detail } = (await res.json().catch(() => ({}))) as { detail?: unknown };
  return typeof detail === "string" ? detail : res.status === 422 ? OLD_PAGE : `The engine answered ${res.status}.`;
};
/** This paper's own address again, saying `q`; where a child holds two copies of one assessment it names the copy. */
function backTo(f: FormData, q: Record<string, string>, qr = String(f.get("qr") ?? "")) {
  const s = new URLSearchParams({ ...(f.get("copy") ? { copy: qr } : {}), ...q });
  return `${paperHref(String(f.get("key") ?? ""), String(f.get("roll") ?? ""))}?${s}`;
}

/** The decision a change to these copies is, from the copies' own kind in the database and never from the form: class papers for a class
 *  practice or class assessment, home papers for the rest. Copies of both at once are no one change. Every action here checks first that a
 *  person is signed in. */
async function decidingFor(qrs: string[]): Promise<Session> {
  const kinds = await sql<{ kind: string | null }[]>`select distinct kind from sheet_instance where qr_code = any(${qrs})`;
  const ofClass = new Set(kinds.map((k) => CLASS_KINDS.includes(k.kind ?? "")));
  if (ofClass.size > 1) redirect("/children/assessments");
  return deciding(ofClass.has(true) ? "class_papers" : "home_papers");
}

/** The one copy a form names, and the person, who may decide it and sees it; anything else goes back to the list with nothing sent. */
async function thisCopy(f: FormData, others: string[] = []): Promise<{ me: Session; qr: string }> {
  const qr = String(f.get("qr") ?? "");
  const named = [qr, ...others];
  if (!named.every((x) => QR.test(x)) || !f.get("key") || !f.get("roll")) redirect("/children/assessments");
  const me = await decidingFor(named);
  await mustSee(me, "papers", named.map((x) => ({ qr: x })));
  return { me, qr };
}

/** What the engine answered, or back to the paper saying it did not answer: slow, the change may still be made, and an error part way is no
 *  answer either, so never "nothing changed". */
async function answered(f: FormData, what: string, call: () => Promise<Response>): Promise<Response> {
  let res: Response;
  try {
    res = await call();
  } catch (e) {
    if (!(e instanceof EngineDown)) throw e;
    redirect(backTo(f, { unsure: e.message === ENGINE_SLOW ? "slow" : "down", what }));
  }
  if (res.status >= 500) redirect(backTo(f, { unsure: "down", what }));
  return res;
}

async function changed(f: FormData, what: "add" | "remove", res: Response): Promise<never> {
  if (!res.ok) {
    const error = await said(res);
    // replaced while the educator was choosing: the copy they were looking at is shown (S22 state 5), from the newer one's address
    const newer = /changed since: use (CS[0-9A-F]{6})/.exec(error)?.[1];
    redirect(backTo(f, { error, what, ...(newer ? { old: String(f.get("qr")) } : {}) }, newer));
  }
  const out = (await res.json()) as { qr: string };
  revalidatePath(paperHref(String(f.get("key")), String(f.get("roll"))));
  return redirect(backTo(f, { done: what }, out.qr));
}

/** The ticked questions off this copy, all in one edit. A refusal stays here and says why. */
export async function removeFromThisPaper(f: FormData): Promise<void> {
  await requireStaff();
  const ids = [...new Set(f.getAll("item_ids").map(String))];
  if (f.has("item_id")) redirect(backTo(f, { error: OLD_PAGE, what: "remove" })); // the form before ADR 0131, one question at a time
  if (!ids.length || ids.length > 40 || !ids.every((x) => ITEM.test(x))) redirect("/children/assessments");
  const { me, qr } = await thisCopy(f);
  await changed(f, "remove", await answered(f, "remove", () => engineSend(`/paper/${qr}/remove`, { by: me.email, item_ids: ids })));
}

/** One question from the bank onto this copy. */
export async function addToThisPaper(f: FormData): Promise<void> {
  await requireStaff();
  const item = String(f.get("item_id") ?? "");
  const at = Number(f.get("at") ?? "") || null;
  if (!ITEM.test(item)) redirect("/children/assessments");
  const { me, qr } = await thisCopy(f);
  await changed(f, "add", await answered(f, "add", () => engineSend(`/paper/${qr}/add`, { by: me.email, item_id: item, at })));
}

/** The change just made to this copy, made on each ticked copy too: all of them, or none. The engine reads the change from its own history. */
export async function applyToOthers(f: FormData): Promise<void> {
  await requireStaff();
  const qrs = [...new Set(f.getAll("qrs").map(String))];
  if (!qrs.length) redirect(backTo(f, { done: "others" }));
  const { me, qr } = await thisCopy(f, qrs);
  const res = await answered(f, "others", () => engineSend(`/paper/${qr}/others`, { by: me.email, qrs }));
  revalidatePath(assessmentHref(String(f.get("key"))));
  redirect(backTo(f, { done: "others", ...(res.ok ? {} : { lost: (await said(res)).slice(0, 600), of: String(qrs.length), ...(f.get("earlier") ? { earlier: "1" } : {}) }) }));
}

/** This copy approved in the educator's name: from now on it may be printed. */
export async function approveThisPaper(f: FormData): Promise<void> {
  await requireStaff();
  const { me, qr } = await thisCopy(f);
  const res = await answered(f, "approve", () => engineSend(`/paper/${qr}/approve`, { by: me.email }));
  revalidatePath(paperHref(String(f.get("key")), String(f.get("roll"))));
  redirect(backTo(f, res.ok ? { done: "approved" } : { error: await said(res) }));
}

// ---- the old Marking card's tools for ONE answer, on the paper screen: the right answer changed for every child, the mistake named, the page chosen, the answer judged ----

const here = (f: FormData, q = "", answer = "") => `${paperHref(String(f.get("key") ?? ""), String(f.get("roll") ?? ""))}${q ? `?${q}` : ""}${answer ? `#a-${answer}` : ""}`;
const ids = (f: FormData) => {
  const result = String(f.get("result_id") ?? "");
  const paper = String(f.get("paper_id") ?? "");
  if (!UUID.test(result) || !UUID.test(paper) || !f.get("key") || !f.get("roll")) redirect("/children/assessments");
  return { result, paper };
};

/** An educator changes the right answer of a question, for every child (ADR 0045). Code checks it first and, refusing, says why in its own
 *  words; otherwise every child's answer to it is marked again, and the page says how many were and how many keep a person's mark. */
export async function changeThisKey(f: FormData): Promise<void> {
  const me = await deciding("questions");
  const { result, paper } = ids(f);
  const slot = String(f.get("slot") ?? "").slice(0, 12);
  const answer = String(f.get("answer") ?? "").trim().slice(0, 40);
  await mustSee(me, "questions", [{ result }, { sheet: paper }]);
  let to: string;
  try {
    const res = await engineSend("/paper/key", { result_id: result, answer, by: me.email });
    const body = (await res.json().catch(() => ({}))) as { detail?: string; now?: string; changed?: unknown[]; left?: unknown[]; unseen?: number };
    const n = (body.changed?.length ?? 0) + (body.unseen ?? 0);
    to = res.ok
      ? here(f, `answer=${result}&key=${encodeURIComponent(`${slot}|${body.now ?? answer}|${n}|${body.left?.length ?? 0}`)}`, result)
      : here(f, `answer=${result}&error=${encodeURIComponent((body.detail ?? `refused (${res.status})`).slice(0, 200))}`, result);
  } catch (e) {
    if (!(e instanceof EngineDown)) throw e;
    to = here(f, `answer=${result}&error=engine`, result);
  }
  revalidatePath(here(f));
  redirect(to);
}

/** A person names the mistake behind a wrong answer no named mistake explains: one press on Jev's shortlist, another named mistake, or none. */
export async function nameThisMistake(f: FormData): Promise<void> {
  const me = await deciding("answers");
  const { result, paper } = ids(f);
  const code = String(f.get("code") ?? "").slice(0, 80);
  if (!code) redirect(here(f, `answer=${result}`));
  await mustSee(me, "answers", [{ result }, { sheet: paper }]);
  let proposed: unknown[][] = [];
  try {
    const sent: unknown = JSON.parse(String(f.get("proposed") ?? "[]"));
    if (Array.isArray(sent)) proposed = sent.filter((x): x is unknown[] => Array.isArray(x));
  } catch {
    proposed = [];
  }
  let why = "";
  try {
    const res = await engineSend("/capture/mistake", { result_id: result, code, by: me.email, proposed });
    if (!res.ok) why = ((await res.json().catch(() => ({}))) as { detail?: string }).detail ?? `refused (${res.status})`;
  } catch (e) {
    if (!(e instanceof EngineDown)) throw e;
    why = "the engine could not be reached";
  }
  revalidatePath(here(f));
  redirect(here(f, `answer=${result}${why ? `&error=${encodeURIComponent(why.slice(0, 200))}` : ""}`, result));
}

/** A person says a page the engine doubts is, or is not, the child's: a new row each time, the latest standing. */
export async function chooseThisPage(f: FormData): Promise<void> {
  const me = await deciding("answers");
  const { result } = ids(f);
  const capture = String(f.get("capture_id") ?? "");
  const page = Number(f.get("file_page"));
  const choice = String(f.get("choice") ?? "");
  if (!UUID.test(capture) || !Number.isInteger(page) || !["theirs", "not_theirs"].includes(choice)) redirect(here(f, `answer=${result}`));
  await mustSee(me, "answers", [{ result }]);
  try {
    await enginePost("/paper/page-choice", { capture_id: capture, file_page: page, choice, by: me.email });
  } catch (e) {
    if (!(e instanceof EngineDown)) throw e;
    redirect(here(f, `answer=${result}&error=engine`, result));
  }
  revalidatePath(here(f));
  redirect(here(f, `answer=${result}`, result));
}

/** The few answers code cannot mark (a comparison symbol, "find the mistake"): only a person can say right, wrong or blank. This answer is settled and
 *  nothing else on the paper is signed off; who judged it is kept as a `read_correction` row whose reading is the engine's own, unchanged. */
export async function judgeThisOne(f: FormData): Promise<void> {
  const me = await deciding("answers");
  const { result, paper } = ids(f);
  const status = String(f.get("status") ?? "");
  if (!["correct", "wrong", "blank"].includes(status)) redirect(here(f, "error=judge"));
  await mustSee(me, "answers", [{ result }, { sheet: paper }]);
  // one statement, so the judgement and the record of who made it land together or not at all
  await sql`
    with judged as (
      update item_result set status = ${status}, misconception_codes = '{}', updated_at = now()
      where id = ${result}::uuid and state = 'candidate' and status = 'needs_teacher'
      returning tenant_id, capture_id, coalesce(raw_read::jsonb ->> 'child_answer', '') as read
    )
    insert into read_correction (tenant_id, child_id, capture_id, item_result_id, model_read, human_read, by, judged)
    select j.tenant_id, si.child_id, c.id, ${result}::uuid, j.read, j.read, ${me.email}, ${status}
    from judged j join capture c on c.id = j.capture_id join sheet_instance si on si.id = c.sheet_instance_id`;
  revalidatePath(here(f));
  redirect(here(f));
}
