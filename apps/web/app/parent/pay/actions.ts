"use server";

import { randomUUID } from "node:crypto";
import { engineSend } from "@/lib/engine";
import { sql } from "@/lib/db";
import { COVERS, type Covers } from "@/lib/fee-services";
import { tokenHash } from "@/lib/password-links";
import { requireParent } from "@/lib/parent-session";
import { schoolToday } from "@/lib/school-clock";
import { parentPay } from "../data";

/** What the claim form sends: the amount in rupees, the day paid ("YYYY-MM-DD"), the UTR / transaction number, and one
 *  screenshot as base64 with its file ending (".jpg" after `readBill` shrinks a photo, else the file's own). */
export type ClaimInput = { covers: Covers | "all" | null; amount: string; paid_on: string; reference: string; screenshot: { b64: string; ext: string } | null };
/** `error`: refused, in words that never repeat the reference; nothing was filed. `sent`: the claim is filed; `kept` says
 *  whether the screenshot reached the private store (false: the engine could not be reached or refused it). */
export type ClaimSaid = { error: string } | { sent: { amount: number; reference: string }; kept: boolean };

const MOST = 5 * 2 ** 20; // "one image, under 5 MB"
const HEIC = new Set(["heic", "heix", "mif1", "msf1"]); // the brand after `ftyp`: an MP4 or MOV also starts with ftyp
const ENDINGS = new Set([".jpg", ".jpeg", ".png", ".webp", ".heic", ".pdf"]);


/** A photo or a PDF by its first bytes (as the engine's `claim_files.is_photo_or_pdf`). */
function isPhotoOrPdf(b: Buffer): boolean {
  const at = (i: number, s: string) => b.subarray(i, i + s.length).toString("latin1") === s;
  return (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) || at(0, "\x89PNG\r\n\x1a\n") || (at(0, "RIFF") && at(8, "WEBP")) || (at(4, "ftyp") && HEIC.has(b.subarray(8, 12).toString("latin1"))) || at(0, "%PDF-");
}

const ENDED = "Not sent. This link has ended. Ask the school office for a new one.";
const WAIT = "Not sent. The office is still checking the payments you sent earlier.";
const MOST_WAITING = 5; // a family's claims the office has not yet checked

/** Files one payment claim for the signed-in parent's own family (`pii.parent_claim_payment`; it moves no balance), then
 *  sends its screenshot to the engine. The claim stands whether or not the file arrives. Never returns or logs the file
 *  or an id. With `token` (the pay link's, ADR 0227) the parent is the link's (`pii.pay_link_parent`); an ended link files nothing. */
export async function claimPayment(input: ClaimInput, token?: string): Promise<ClaimSaid> {
  let parent: string;
  if (token === undefined) parent = (await requireParent()).id;
  else {
    const [link] = await sql<{ parent: string | null }[]>`select pii.pay_link_parent(${tokenHash(String(token))}) as parent`;
    if (!link?.parent) return { error: ENDED };
    parent = link.parent;
  }
  const text = String(input?.amount ?? "").trim();
  const amount = Number(text);
  if (!/^\d+(\.\d{1,2})?$/.test(text) || !(amount > 0) || amount >= 1e10) return { error: "Not sent. Type the amount you paid, in rupees." };
  const paid_on = String(input.paid_on ?? "");
  const day = new Date(`${paid_on}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paid_on) || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== paid_on || paid_on > (await schoolToday())) {
    return { error: "Not sent. Choose the day you paid." };
  }
  const reference = String(input.reference ?? "").trim();
  if (reference.length < 4 || reference.length > 40) return { error: "Not sent. Type the UTR / transaction number on your receipt." };
  const shot = input.screenshot;
  if (!shot?.b64) return { error: "Not sent. Choose the screenshot of your payment." };
  const ext = String(shot.ext ?? "").toLowerCase();
  const bytes = Buffer.from(shot.b64, "base64");
  if (!ENDINGS.has(ext) || !bytes.length || !isPhotoOrPdf(bytes)) return { error: "Not sent. The screenshot must be a photo or a PDF." };
  if (bytes.length > MOST) return { error: "Not sent. The screenshot must be under 5 MB." };

  const pay = await parentPay(parent);
  if ((pay?.claims ?? []).filter((c) => c.status === "submitted").length >= MOST_WAITING) return { error: WAIT };

  // what the money is for (ADR 0296): the parent says when more than one is owed; when only one is, it is for that; "all" is shared out by the database
  const owed = [...(pay?.lines ?? []), ...(pay?.coming ?? [])];
  // what is already being checked is not asked about again, as the form shows it (lib/parent-due.ts)
  const still = owed.filter((l) => l.left > 0);
  const kinds = COVERS.filter((k) => (still.length ? still : owed).some((l) => l.covers === k));
  const said = kinds.find((k) => k === input.covers);
  if (still.length && kinds.length > 1 && !said && input.covers !== "all") return { error: "Not sent. Choose what this payment is for." };
  const covers = kinds.length > 1 ? (said ?? null) : (kinds[0] ?? null);
  const [made] = await sql<{ id: string }[]>`select pii.parent_claim_payment(${parent}, ${amount}, ${paid_on}, ${reference}, ${randomUUID()}, ${covers}) as id`;
  let kept = false;
  try {
    kept = (await engineSend("/fees/claims/screenshot", { claim_id: made.id, b64: shot.b64, ext })).ok;
  } catch {
    // the engine is down: the claim stands, `kept` stays false (never rethrown, never logged)
  }
  return { sent: { amount, reference }, kept };
}

/** What a payment screenshot says (ADR 0232): the UTR / transaction number, the amount and the day, each null when it was
 *  not read. Needs the same parent or pay link as `claimPayment` (an ended link or no session reads nothing). It only
 *  suggests; the parent checks and sends. Never throws, never logs, keeps nothing. */
export type ScreenshotRead = { reference: string | null; amount: string | null; paid_on: string | null };
const NOTHING_READ: ScreenshotRead = { reference: null, amount: null, paid_on: null };

export async function readScreenshot(shot: { b64: string; ext: string }, token?: string): Promise<ScreenshotRead> {
  try {
    if (token === undefined) await requireParent();
    else {
      const [link] = await sql<{ parent: string | null }[]>`select pii.pay_link_parent(${tokenHash(String(token))}) as parent`;
      if (!link?.parent) return NOTHING_READ;
    }
    const ext = String(shot?.ext ?? "").toLowerCase();
    const bytes = Buffer.from(String(shot?.b64 ?? ""), "base64");
    if (!ENDINGS.has(ext) || !bytes.length || bytes.length > MOST || !isPhotoOrPdf(bytes)) return NOTHING_READ;
    if (ext === ".pdf" || ext === ".heic") return NOTHING_READ; // the reader takes photos only (ADR 0232): the parent types it
    const res = await engineSend("/fees/claims/read", { b64: shot.b64, ext });
    if (!res.ok) return NOTHING_READ;
    const got = (await res.json()) as Partial<ScreenshotRead>;
    const text = (v: unknown) => (typeof v === "string" && v ? v : null);
    return { reference: text(got.reference), amount: text(got.amount), paid_on: text(got.paid_on) };
  } catch {
    return NOTHING_READ; // no session, the engine down: the parent types it, as before
  }
}
