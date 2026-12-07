// The rows and chats the parent desk's page specs (u162, and its hidden twin) build for themselves: two classes of their own
// (U162A, taught by the spec's educator; U162B, taught by nobody of the spec), an educator who teaches no class, a
// coordinator (a desk reader), and the chats of the run's own Chatwoot (tests/fake-chatwoot.mjs). Every name, number and
// word is made up; the names are tests/fake-names.ts's (children, staff), a parent is "<child>'s mother/father". No phone of a real person: the made-up parent's number is 90000 16201.
import type { Browser, BrowserContext } from "@playwright/test";
import type { Sql } from "postgres";
import { CHATWOOT_PORT } from "../playwright.config";
import { sessionFor } from "./inventory-fixtures";
import { aClass, aPerson } from "./rows";

export const A = "U162A";
export const B = "U162B";
export const LABEL_A = "class-k2-u162a"; // lib/desk.ts classLabel("K2", "U162A"), as the engine's router writes it
export const LABEL_B = "class-k2-u162b";
export const EDUCATOR = { email: "u162-educator@cornerstone.test", name: "Asha Almond", role: "educator", classes: [A], subjects: ["NUM"] };
export const NO_CLASS = { email: "u162-noclass@cornerstone.test", name: "Bina Basil", role: "educator", classes: [] as string[], subjects: ["NUM"] };
export const COORDINATOR = { email: "u162-coordinator@cornerstone.test", name: "Chetan Clove", role: "coordinator", classes: [] as string[] };
export const PHONE = "9000016201"; // never on a page, in any form
export const MINE = 9101; // K2 U162A, Finn Fox's mother waiting
export const THEIRS = 9102; // K2 U162B
export const NOBODYS = 9103; // no class yet
const now = Math.floor(Date.now() / 1000);

const msg = (id: number, type: number, text: string, at: number, name: string, priv = false) => ({ id, content: text, message_type: type, private: priv, created_at: at, sender_type: type === 0 ? "Contact" : "User", sender: { name } });
const chat = (id: number, labels: string[], name: string, last: ReturnType<typeof msg>) => ({
  id,
  labels,
  status: "open",
  inbox_id: 3,
  can_reply: true,
  timestamp: last.created_at,
  last_non_activity_message: last,
  meta: { sender: { name, phone_number: `+91${PHONE}` } },
});

export const CHATS = {
  conversations: [
    chat(MINE, [LABEL_A, "absence"], "Finn Fox's mother", msg(3, 0, "Will Finn need to make up the worksheet?", now - 3 * 3600, "Finn Fox's mother")),
    chat(THEIRS, [LABEL_B, "concern"], "Gus Goat's father", msg(5, 0, "Words for the other class only", now - 2 * 3600, "Gus Goat's father")),
    chat(NOBODYS, ["grievance"], "Finn Fox's mother", msg(6, 0, "The fee receipt never came", now - 3600, "Finn Fox's mother")),
  ],
  messages: {
    [MINE]: [
      msg(1, 0, "Finn will be away on 9 and 10 Dec", now - 4 * 3600, "Finn Fox's mother"),
      msg(2, 1, "Office: marked on the register", now - 3.5 * 3600, "Dev Dill", true),
      msg(3, 0, "Will Finn need to make up the worksheet?", now - 3 * 3600, "Finn Fox's mother"),
    ],
    [THEIRS]: [msg(5, 0, "Words for the other class only", now - 2 * 3600, "Gus Goat's father")],
    [NOBODYS]: [msg(6, 0, "The fee receipt never came", now - 3600, "Finn Fox's mother")],
  },
};

const desk = `http://127.0.0.1:${CHATWOOT_PORT}`;
/** The run's Chatwoot holds exactly CHATS (and has forgotten every call). */
export async function freshChats(): Promise<void> {
  const r = await fetch(`${desk}/__test/state`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(CHATS) });
  if (!r.ok) throw new Error("the fake Chatwoot did not take the chats");
}
/** What the engine asked of the run's Chatwoot since `freshChats`. */
export const chatwootCalls = async (): Promise<{ method: string; path: string; body: Record<string, unknown> }[]> => (await fetch(`${desk}/__test/calls`)).json();
/** The chats as the run's Chatwoot holds them now. */
export const chatsNow = async (): Promise<{ id: number; labels: string[]; status: string }[]> => (await fetch(`${desk}/__test/conversations`)).json();

/** The classes and the three people; made once, a second run finds them. */
export async function deskRows(sql: Sql): Promise<void> {
  await aClass(sql, A, "K2", ["Finn"]);
  await aClass(sql, B, "K2", ["Gus"]);
  for (const p of [EDUCATOR, NO_CLASS, COORDINATOR]) await aPerson(sql, p);
}

/** A browser context signed in as `email`, the way the site signs anyone in. */
export async function signedIn(browser: Browser, email: string): Promise<BrowserContext> {
  const context = await browser.newContext({ baseURL: "http://localhost:3100", viewport: { width: 1280, height: 800 } });
  await context.addCookies([{ name: "cs_staff", value: sessionFor(email), domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return context;
}
