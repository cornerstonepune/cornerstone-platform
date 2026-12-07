"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Waits } from "@/lib/reading-words";
import { markAnswer, signOffAll, tellWritten, type Mark as Said } from "./mark-action";

// What the Check table holds of each answer while a person works on the page, and the three things that write: a word said of one answer,
// a button pressed on one, and the whole paper accepted. Every write goes through the server, which marks; nothing here works out right or wrong.
export type Mark = "right" | "wrong" | "working" | "blank" | "judge";
export type Q = {
  id: string;
  label: string;
  question: string;
  /** what this box asks, as printed beside it ("8 × 438 =") */
  asks: string;
  /** the engine's mark, or "judge" where it has given none yet */
  mark: Mark;
  /** why it waits for a person, in short words, and whether the reader only guessed at it (`doubt`); null for an answer the system settled */
  waits: Waits | null;
  /** the same said whole */
  says: string;
  /** read as blank: accepted as shown, it says the child wrote nothing */
  blank: boolean;
  /** not digits (a tick, a sentence): code cannot mark it, so the person says right or wrong */
  byHand: boolean;
  /** the engine holds a reading of it that a person may judge now */
  open: boolean;
  /** signed off: read-only until a person presses Correct this answer */
  signedOff: boolean;
  /** what is stored of it, as the page was drawn from it: sent back with a save, which is refused where another person has been since */
  shown: string;
  capture: string;
  page: number;
  box: number[] | null;
  /** the question's own region is known on its page (else the whole page is shown) */
  outlined: boolean;
  /** the right answer the engine holds */
  answer: string | null;
  /** the reading as it stands: a person's word, else the engine's reading, else its guess */
  read: string;
  /** the reader's own reading, before anything a person said: what a typed reading is compared with */
  system: string;
};
export type Row = {
  value: string; mark: Mark;
  /** what the box holds when put back (Esc): the last saved or shown value, and the mark it had */
  kept: string; keptMark: Mark; keptNote: string;
  /** the saved reading is not the system's own */
  misread: boolean;
  blank: boolean; byHand: boolean; shown: string;
  /** a person has said a word of it on this page; typed and not yet saved; being saved; a signed-off or settled answer opened to be changed */
  said: boolean; dirty: boolean; busy: boolean; unlocked: boolean;
  error: string; note: string;
};
export type Rows = Record<string, Row>;

export const CHANGED = "changed since you opened this page: look again";
const fresh = (q: Q, moved: boolean): Row => ({
  value: q.read, mark: q.mark, kept: q.read, keptMark: q.mark, keptNote: moved ? CHANGED : "", misread: q.read !== q.system, blank: q.blank, byHand: q.byHand, shown: q.shown, said: false, dirty: false, busy: false, unlocked: false, error: "", note: moved ? CHANGED : "",
});
/** A row for each answer the server sent: kept as the person left it where what is stored is what the row was drawn from or last saved;
 *  built again where the answer is new (the paper read again) or another person has since said something of it. */
const built = (items: Q[], was: Rows = {}): Rows => Object.fromEntries(items.map((q) => [q.id, was[q.id]?.shown === q.shown ? was[q.id] : fresh(q, !!was[q.id])]));
const many = (qs: Q[]) => `Question${qs.length > 1 ? "s" : ""} ${qs.map((q) => q.label).join(", ")}`;

/** The rows the one button still waits for. A guess is never accepted by the button: each row the reader only guessed at (or found
 *  nothing for) takes one press of its own first, and so does an answer code cannot mark. */
export const needs = (items: Q[], rows: Rows): Q[] =>
  items.filter((q) => {
    const r = rows[q.id];
    // a row the reader only guessed at, not yet said; and any row with no mark that a person's word has not settled (a tick or a sentence
    // not marked; a number of which something code cannot mark was typed)
    return !r.dirty && ((q.waits && !r.said && (q.waits.doubt || (!r.value.trim() && !r.blank))) || (r.mark === "judge" && (r.said || (!!q.waits && !q.waits.doubt))));
  });
/** The same in words, or "" where the button may be pressed. */
export function waitsFor(items: Q[], rows: Rows): string {
  const n = needs(items, rows);
  if (!n.length) return "";
  // a number's reading is confirmed or said blank; a tick or a sentence is marked by the person
  const how = n.every((q) => rows[q.id].byHand) ? "Right or Wrong" : n.some((q) => rows[q.id].byHand) ? "Reading correct or Blank (Right or Wrong for a tick or a sentence)" : "Reading correct or Blank";
  return `${many(n)} still ${n.length > 1 ? "need" : "needs"} a click from you: ${how}.`;
}

export function usePaperRows({ items, paper, next, onShow }: { items: Q[]; paper: string; next?: { href: string }; onShow: (id: string) => void }) {
  const router = useRouter();
  const [state, setState] = useState<Rows>(() => built(items));
  const [from, setFrom] = useState(items);
  let rows = state;
  if (from !== items) {
    // the server has sent the paper again (a refused sign-off, the paper read again): the rows follow it
    rows = built(items, state);
    setFrom(items);
    setState(rows);
  }
  // what the rows hold now, kept beside the state so that a save which runs after the press that asked for it reads the newest word
  const latest = useRef(rows);
  useEffect(() => {
    latest.current = rows;
  });
  const change = (to: (rs: Rows) => Rows) => {
    latest.current = to(latest.current);
    setState(latest.current);
  };
  const patch = (id: string, p: Partial<Row>) => change((rs) => (rs[id] ? { ...rs, [id]: { ...rs[id], ...p } } : rs));
  // one save at a time, in the order asked: a reading typed is saved before the sign-off that follows it
  const queue = useRef<Promise<void>>(Promise.resolve());
  const enqueue = (run: () => Promise<void>) => {
    queue.current = queue.current.then(run).catch(() => undefined);
  };
  const [signing, setSigning] = useState(false);
  const [done, setDone] = useState(false);
  const [refused, setRefused] = useState("");

  /** What the child wrote, said by a person: saved in place, and the row shows the mark the engine gives it. */
  const saveNow = async (q: Q, wrote: string, blank = false): Promise<boolean> => {
    const was = latest.current[q.id];
    if (!was) return false;
    patch(q.id, { busy: true, dirty: false, error: "" });
    try {
      const r = await tellWritten({ result: q.id, paper, wrote, blank, shown: was.shown, correct: was.unlocked });
      if (!r.ok) {
        patch(q.id, { busy: false, dirty: true, error: r.error });
        // another person's word, the paper read again, a page that may be another child's: the page is drawn again from what is stored
        if (r.moved || r.locked) router.refresh();
        return false;
      }
      const now = blank ? "" : wrote;
      const note = q.signedOff
        ? `corrected: ${q.read || "blank"} is now ${now || "blank"}, as new evidence in your name`
        : now === q.system ? `you confirmed ${now || "blank"}` : `system read ${q.system || "nothing"}, you ${now ? `typed ${now}` : "said blank"}`;
      patch(q.id, {
        busy: false, said: true, unlocked: false, value: now, kept: now, keptMark: r.mark, keptNote: note, misread: now !== q.system, mark: r.mark, blank: r.mark === "blank", shown: r.shown,
        note,
        error: r.mark !== "judge" ? "" : was.byHand ? "Code cannot mark these words: say Right or Wrong." : "Code cannot mark that: type the number the child wrote, or press Blank.",
      });
      return true;
    } catch {
      patch(q.id, { busy: false, dirty: true, error: "Nothing was saved. Try again." });
      return false;
    }
  };
  const save = (q: Q, wrote: string, blank = false) => {
    patch(q.id, { busy: true, dirty: false, error: "" });
    enqueue(async () => void (await saveNow(q, wrote, blank)));
  };
  /** Blank (the child wrote nothing: a word the engine marks), or Right, Wrong or Wrong with working said by a person of an answer code
   *  cannot mark (a tick, a sentence): words typed and not yet saved are saved first. A number is never marked here: the server refuses it. */
  const press = (q: Q, m: Said) => {
    if (m === "blank") return save(q, "", true);
    patch(q.id, { busy: true, error: "" });
    enqueue(async () => {
      try {
        const row = latest.current[q.id];
        if (!row) return;
        const wrote = row.value.trim();
        // words the engine marked by itself need no judgement
        if (row.dirty && wrote && (!(await saveNow(q, wrote)) || latest.current[q.id].mark !== "judge")) return;
        const r = await markAnswer({ result: q.id, paper, mark: m, shown: latest.current[q.id].shown });
        patch(q.id, r.ok ? { busy: false, dirty: false, said: true, mark: r.mark, keptMark: r.mark, kept: latest.current[q.id].value, blank: r.mark === "blank", shown: r.shown, error: "" } : { busy: false, error: r.error });
        if (!r.ok && (r.moved || r.locked)) router.refresh();
      } catch {
        patch(q.id, { busy: false, error: "Nothing was saved. Try again." });
      }
    });
  };

  /** "All correct": the readings typed and not yet saved are saved first, each as its own word; then every row the reader stands behind
   *  is accepted as shown and the paper signed off. A row the reader only guessed at is never sent: the button is off until it is said. */
  const signOff = () => {
    setSigning(true);
    setRefused("");
    enqueue(async () => {
      const stop = (said: string, at?: string) => {
        setSigning(false);
        setRefused(said);
        if (at) onShow(at);
      };
      try {
        for (const q of items) {
          const row = latest.current[q.id];
          if (row?.dirty && !(row.value.trim() && (await saveNow(q, row.value.trim())))) return stop(`Question ${q.label} was not saved: type what the child wrote, or press Blank.`, q.id);
        }
        const now = latest.current;
        const still = waitsFor(items, now);
        if (still) return stop(still);
        const send = items.filter((q) => q.waits && !now[q.id].said).map((q) => ({ result: q.id, wrote: now[q.id].value.trim(), blank: !now[q.id].value.trim() }));
        const r = await signOffAll({ paper, rows: send, shown: Object.fromEntries(items.map((q) => [q.id, now[q.id].shown])) });
        const sent = new Set(send.map((x) => x.result));
        change((rs) =>
          Object.fromEntries(Object.entries(rs).map(([id, row]) => {
            // only a row this press wrote changes (what is stored of it is no longer what the row was drawn from): it is said, it shows the
            // mark the engine gave, and one the engine could not mark is the person's to mark, in its row
            if (!sent.has(id) || !r.shown[id] || r.shown[id] === row.shown) return [id, row];
            const mark = r.marks[id] ?? row.mark;
            return [id, { ...row, mark, keptMark: mark, kept: row.value, blank: mark === "blank", shown: r.shown[id], said: true, dirty: false, busy: false }];
          })),
        );
        if (!r.ok) {
          stop(r.error, r.at);
          // what is stored now is drawn again: a row another person has said something of, an answer the engine has since held, the paper read again
          router.refresh();
          return;
        }
        setDone(true);
        // the next paper takes this one's place; after the last one back, this page says how the assessment stands
        if (next) router.push(next.href);
        else router.refresh();
      } catch {
        // the press may have reached the server and its answer been lost: pressed again, it writes nothing twice (`signOffAll`)
        stop("No answer came back. Press again: nothing is written twice.");
      }
    });
  };
  const isDirty = (id: string) => !!latest.current[id]?.dirty;
  return { rows, patch, isDirty, save, press, signOff, signing, done, refused, why: waitsFor(items, rows) };
}
