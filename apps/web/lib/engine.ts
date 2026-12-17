// The one place the app talks to the engine over HTTP.
//
// Everything else the app needs is a row it can read for itself. Two things are not: the scan of a
// child's paper, which lives on the school's disk beside the engine and never in the database
// (rule 6), and marking a corrected reading, which is computation and therefore the engine's
// (ARCHITECTURE.md §1). The key stays on the server — a browser never sees it, and never fetches
// the engine directly.
import { createHmac } from "node:crypto";
import type { EngineRoutes } from "./engine-routes";
import tokens from "@/design-system/tokens.json";
import { NO_PICTURE } from "./no-picture";
import { noteRead } from "./test-hooks";

// Read at call time, not at module load: the repo-root .env is loaded by `lib/db`, and which of
// these two modules a request touches first is not ours to decide.
const base = () => (process.env.ENGINE_URL ?? "http://localhost:8000").replace(/\/$/, "");

// The routes the engine serves, written from the engine itself (lib/engine-routes.ts): a path the engine does not
// have, or a body field one of its routes does not take, does not compile (goals/p1-types-hold.yaml). A caller
// writes a route as it calls it: each `{name}` in the engine's path is any text, and a query string may follow.
type Filled<P extends string> = P extends `${infer A}{${string}}${infer B}` ? `${A}${string}${Filled<B>}` : P;
type Called<P extends string> = Filled<P> | `${Filled<P>}?${string}`;
type Route = keyof EngineRoutes;
type PathOf<M extends string, R extends Route = Route> = R extends `${M} ${infer P}` ? Called<P> : never;
export type GetPath = PathOf<"GET">;
export type PostPath = PathOf<"POST">;
/** The body the engine's POST route at `P` takes, as the engine declares it. */
export type BodyOf<P extends string, R extends Route = Route> = R extends `POST ${infer Q}`
  ? P extends Called<Q>
    ? EngineRoutes[R]
    : never
  : never;

export class EngineDown extends Error {}

/** What a person is told while the engine cannot be reached: a deploy restarts it, and its door (Caddy, on the server)
 *  answers 502, 503 or 504 with no engine behind it, or nothing answers at all (goals/l8-deploy-without-downtime.yaml).
 *  The engine's own routes never answer those three, so a page that asked still sees every answer the engine gives. */
export const ENGINE_RESTARTING = "The engine is restarting. Try again in a minute.";
const DOOR_WITHOUT_ENGINE = new Set([502, 503, 504]);

/** What a person is told when the engine took longer than the page could wait (a slow answer, not a restart). */
export const ENGINE_SLOW = "The engine did not answer in time. Try again in a minute.";

async function reached(call: Promise<Response>): Promise<Response> {
  let res: Response;
  try {
    res = await call;
  } catch (e) {
    throw new EngineDown(e instanceof Error && e.name === "TimeoutError" ? ENGINE_SLOW : ENGINE_RESTARTING);
  }
  // The engine itself answers 503 with a JSON {detail} when a setting row is missing (app.py, MissingSetting): that is its
  // answer, not a door with no engine behind it, so the caller reads it. Caddy's own 502-504 carry no JSON.
  if (DOOR_WITHOUT_ENGINE.has(res.status) && !(res.headers.get("content-type") ?? "").includes("application/json")) throw new EngineDown(ENGINE_RESTARTING);
  return res;
}

function key(): string {
  const k = process.env.ENGINE_KEY;
  if (!k) throw new EngineDown("ENGINE_KEY is not set, so this app cannot reach the engine.");
  return k;
}

// A call to the engine gives up after this long rather than holding a page or an action open until
// Vercel's five-minute limit. Rendering a printed paper takes a few seconds; nothing takes a minute.
const ENGINE_WAIT_MS = 30_000;

export async function engineGet(path: GetPath): Promise<Response> {
  return engineGetWithin(path, ENGINE_WAIT_MS);
}

/** engineGet with its own, shorter wait, for a page that must render within a deadline. */
export async function engineGetWithin(path: GetPath, waitMs: number): Promise<Response> {
  return reached(
    // noted like a POST (lib/test-hooks.ts), inside the call: a read a test refuses is the engine not answering
    noteRead(`engine ${path}`).then(() =>
      fetch(`${base()}${path}`, {
        headers: { "X-Engine-Key": key() },
        cache: "no-store",
        signal: AbortSignal.timeout(waitMs),
      }),
    ),
  );
}

/** An image the engine makes or reads off the school's disk — a scan, a paper as printed, one
 *  question as it prints — handed on as the response. The caller has already checked that a member
 *  of staff is asking. */
export async function engineImage(path: GetPath): Promise<Response> {
  try {
    const res = await engineGet(path);
    if (!res.ok) {
      const why = ((await res.json().catch(() => ({}))) as { detail?: string }).detail ?? "not found on this machine";
      if (!/\.(jpg|png)(\?|$)/.test(path)) return new Response(why, { status: res.status });
      return said(why.startsWith("the scan is not on this machine") ? "The scan is not on the server yet." : "The engine has no picture for this.", why);
    }
    return new Response(res.body, {
      headers: {
        "content-type": res.headers.get("content-type") ?? "image/jpeg",
        "cache-control": "private, max-age=300",
      },
    });
  } catch (e) {
    const why = e instanceof EngineDown ? e.message : "could not fetch the page";
    if (!/\.(jpg|png)(\?|$)/.test(path)) return new Response(why, { status: 503 });
    return said("The engine is not answering.", why);
  }
}

/** Why there is no picture, as a picture: an <img> cannot show a sentence, and a broken-image icon told
 *  Nimish nothing (2026-09-25, a paper read on the Mac before the server had its scan). Shown to staff
 *  only — the route has already checked who is asking. */
function said(headline: string, detail = ""): Response {
  const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c] ?? c);
  // An image file cannot read the page's CSS, so its colours are read from tokens.json (light: an image has no theme).
  const c = (name: string) => {
    const v = tokens.color.tokens.find((t) => t.name === name)?.value;
    return typeof v === "string" ? v : (v?.light ?? "currentColor");
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${NO_PICTURE.w}" height="${NO_PICTURE.h}" viewBox="0 0 ${NO_PICTURE.w} ${NO_PICTURE.h}">
  <rect width="${NO_PICTURE.w}" height="${NO_PICTURE.h}" fill="${c("surface")}" stroke="${c("line-control")}"/>
  <text x="20" y="48" font-family="Georgia, serif" font-size="20" fill="${c("ink")}">${esc(headline)}</text>
  <text x="20" y="80" font-family="system-ui, sans-serif" font-size="13" fill="${c("ink-muted")}">${esc(detail.slice(0, 90))}</text>
</svg>`;
  return new Response(svg, { status: 200, headers: { "content-type": "image/svg+xml", "cache-control": "no-store" } });
}

/** A POST whose whole answer the caller reads, status and body — for a call where a refusal is
 *  itself the answer, such as the engine saying in words why it would not take a correction. */
export async function engineSend<P extends PostPath>(path: P, body: BodyOf<P>): Promise<Response> {
  return engineSendWithin(path, body, ENGINE_WAIT_MS);
}

/** The same, giving up after `waitMs`: for a read a page can do without (Today's), so a slow engine is a sentence, not a hung page. */
export async function engineSendWithin<P extends PostPath>(path: P, body: BodyOf<P>, waitMs: number): Promise<Response> {
  await noteRead(`engine ${path}`);
  return reached(
    fetch(`${base()}${path}`, {
      method: "POST",
      headers: { "X-Engine-Key": key(), "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(waitMs),
    }),
  );
}

export async function enginePost<P extends PostPath>(path: P, body: BodyOf<P>): Promise<unknown> {
  const res = await engineSend(path, body);
  if (!res.ok) throw new EngineDown(`The engine refused that (${res.status}). Nothing was changed.`);
  return await res.json();
}

/** After a person signs off a paper — checks the website writes itself — what the reader's trust now settles is marked
 *  again (`POST /capture/trusted`, goals/ny2-the-queue-shrinks.yaml) → whether the engine did. The sign-off stands either
 *  way: when the engine is not answering, the next check marks it again, and the page says so. */
export async function markWhatTrustSettles(): Promise<boolean> {
  try {
    await enginePost("/capture/trusted", null);
    return true;
  } catch (e) {
    if (e instanceof EngineDown) return false;
    throw e;
  }
}

/** Where a browser sends a scan, and the token it sends with it, for `email` (goals/n8-upload-on-marking.yaml, ADR
 *  0092) — or null when this site has no engine. A scan is sent by the educator's browser straight to the engine: a
 *  Vercel function takes at most 4.5 MB, and a class's scan is tens. The key stays here; the browser is given only this
 *  token, signed with it, naming who sends and good for half an hour, which the engine takes for nothing but
 *  `POST /read/upload` (`deps.require_upload_token`). */
export function uploadTicket(email: string, now = Date.now(), to: "/read/upload" | "/voice/notes" | "/voice/notes/photo" = "/read/upload"): { url: string; token: string } | null {
  const k = process.env.ENGINE_KEY;
  if (!k || !process.env.ENGINE_URL) return null;
  const body = `${Buffer.from(email).toString("base64url")}.${now + UPLOAD_LIFE_MS}`;
  return { url: `${base()}${to}`, token: `${body}.${createHmac("sha256", k).update(`upload.${body}`).digest("hex")}` };
}

/** The same for a K2 voice note (task M1-04): her recording goes from the phone straight to `POST /voice/notes`. */
export const voiceTicket = (email: string) => uploadTicket(email, Date.now(), "/voice/notes");
/** The same for a photo of the lesson's work or board on a note: `POST /voice/notes/photo`. */
export const photoTicket = (email: string) => uploadTicket(email, Date.now(), "/voice/notes/photo");
const UPLOAD_LIFE_MS = 30 * 60_000;
