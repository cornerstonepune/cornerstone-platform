"use server";

import { mustHold } from "@/lib/rights";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { assessmentHref } from "@/lib/assessment-ui";
import { deciding, mustSee } from "@/lib/decides";
import { EngineDown, engineSend } from "@/lib/engine";
import { refusal } from "@/lib/timetable-ui";
import { childrenIfAll } from "./assessment-reach";

// Leaving a question out of an assessment's marks, and putting it back (ADR 0168, S22 R9): said once, for every child's paper of the assessment,
// so it is the educator who may sign off every one of those papers who says it. The engine writes the word and says where it refuses.
const UUID = /^[0-9a-f-]{36}$/;
const KEY = /^(practice|assessment|evaluation|focus|custom|earlier)~[^~]{0,60}~[^~]{0,20}~.{0,2000}$/;
const WHYS = ["format", "printing", "not_taught", "other"];
export type Left = { ok: true } | { ok: false; error: string };

/** The signer, once every paper of the assessment, whoever's, is one they see; otherwise the refusal page. */
async function mayTouch(key: string, paper: string) {
  const me = await deciding("papers");
  await mustSee(me, "papers", [{ sheet: paper }]);
  if ((await childrenIfAll(me, key)) === null) redirect("/refused?kind=papers&paper=1");
  return me;
}

async function say(send: () => Promise<Response>, key: string, none: string): Promise<Left> {
  try {
    const res = await send();
    if (!res.ok) return { ok: false, error: await refusal(res, `The engine refused that (${res.status}). ${none}`) };
  } catch (e) {
    if (!(e instanceof EngineDown)) throw e;
    return { ok: false, error: `The engine is not answering; ${none.toLowerCase()}` };
  }
  revalidatePath("/children/assessments/[key]/[roll]", "page");
  revalidatePath(assessmentHref(key));
  return { ok: true };
}

/** `answer` (an answer of this paper) and the `also` boxes (their rids) left out of every child's paper of the assessment, with why. */
export async function leaveOut(input: { key: string; paper: string; answer: string; also: string[]; why: string; words: string }): Promise<Left> {
  await mustHold("assessments");
  const { key, paper, answer, why } = input;
  const words = input.words.trim();
  if (!KEY.test(key) || !UUID.test(paper) || !UUID.test(answer) || !WHYS.includes(why) || !words) return { ok: false, error: "That is not a question to leave out." };
  const me = await mayTouch(key, paper);
  return say(() => engineSend("/assessment/leave-out", { key, answer, also: input.also, why, words: words.slice(0, 200), by: me.email }), key, "Nothing was left out.");
}

/** One question put back into the marks of every child's paper of the assessment. */
export async function putBack(input: { key: string; paper: string; answer: string }): Promise<Left> {
  await mustHold("assessments");
  const { key, paper, answer } = input;
  if (!KEY.test(key) || !UUID.test(paper) || !UUID.test(answer)) return { ok: false, error: "That is not a question to put back." };
  const me = await mayTouch(key, paper);
  return say(() => engineSend("/assessment/put-back", { key, answer, by: me.email }), key, "Nothing was put back.");
}
