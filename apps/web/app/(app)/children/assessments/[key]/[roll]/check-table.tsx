"use client";
import { useState, type KeyboardEvent as RKeyboardEvent } from "react";
import { DataTable } from "@/components/data-table";
import type { Column } from "@/lib/ux-rules";
import type { Mark as Said } from "./mark-action";
import { CHANGED, couldNot, noReading, type Mark, type Q, type Rows } from "./check-rows";
import { LeaveOut } from "./leave-out";
import { putBack } from "./leave-action";
import { Cut, type Shape } from "./paper-picture";
import { Tag } from "./tag";
import { Button } from "@/components/ui/button";
import { Menu } from "@/components/ui/menu";

// The Check table (S22 C1; ADR 0137 as amended 4 Dec 2026): one row an answer. The answers that wait come first, in page order, the ones
// the system settled folded under one line; with nothing waiting, the rows show by page, each page under its own open heading. A number's row asks one thing, is the system's reading what the child wrote: the question,
// the correct answer, the child's writing cut out of the photograph, what the system read (shown, never typed in), Fix reading beside it
// (empty unless the system got it wrong), and the result code gives the fix if there is one, else the system's reading (shown, never pressed).
// A number's row has no button (ADR 0160); after sign-off a "⋯" menu has Correct this answer. Only a tick or a sentence, which code cannot
// mark, has Right, Wrong and Wrong with working.
const WORDS: Record<Mark, string> = { right: "Right", wrong: "Wrong", working: "Wrong, with working", blank: "Blank", judge: "Not marked" };
// the result as a tag: its colour, and its word where the full one is too long for a row of one line (the full one is still said)
const RESULT: Record<Mark, { of: "ok" | "late" | "quiet"; shows: string }> = {
  right: { of: "ok", shows: "✓ Right" }, wrong: { of: "late", shows: "✕ Wrong" }, working: { of: "late", shows: "✕ Wrong ✎" },
  blank: { of: "quiet", shows: "○ Blank" }, judge: { of: "quiet", shows: "Not marked" },
};
// why a row waits, in a word or two (the whole sentence is the tag's title, and is said to a screen reader)
const WHY: Record<string, string> = {
  "reader unsure": "Unsure", "not found on the photo": "Not found", "read as wrong": "Read as wrong", "read as blank": "Read as blank", "a guess": "Guess",
  "spot-check": "Spot-check", "not trusted yet": "Not trusted", "readers disagree": "Disagree", "ink unclear": "Unclear", "yours to read": "To read", "yours to mark": "To mark",
};
// a tick or a sentence: each mark a button in its colour always (the kit's state colours, by `data-state`), a tint until it is the row's mark
const BUTTONS: { mark: Said; state: "ok" | "late" | "quiet"; glyph: string; words: string }[] = [
  { mark: "right", state: "ok", glyph: "✓", words: "Right" },
  { mark: "wrong", state: "late", glyph: "✕", words: "Wrong" },
  { mark: "blank", state: "quiet", glyph: "○", words: "Blank" },
];
// what a row says under its Result (ADR 0160, S22 R8a/R8b), in full
const UNSURE = "The system was unsure: glance at the picture, fix it only if it is wrong.";
const NEEDS = "The system could not read this box. Type what the child wrote, or B for blank.";
const BTN = "btn secondary whitespace-nowrap !gap-[var(--space-1)] !border-[var(--c)] !bg-[var(--cb)] !px-[var(--space-2)] !text-[var(--c)] aria-pressed:!bg-[var(--c)] aria-pressed:!text-[var(--panel)]";
const IN_FOCUS = "!bg-[var(--highlight)] [&>td]:!bg-[var(--highlight)]";
const pageOf = (q: Q) => `${q.capture}/${q.page}`;

/** A number of which a person typed something code cannot mark (a "?"): it waits for a number, never for Right or Wrong. */
export const unmarked = (q: Q, rows: Rows) => !rows[q.id].byHand && rows[q.id].mark === "judge" && !rows[q.id].dirty && (rows[q.id].said || q.waits?.words === "yours to mark");

/** "5 right · 2 wrong": how a group of rows stands by the marks they hold now; a question left out counts in none of them and is said last.
 *  `mark`: the right ones as "12 of 19 right", of the questions that count. */
export const tally = (qs: Q[], rows: Rows, mark = false) => {
  const counts = qs.filter((q) => !q.leftOut);
  const out = qs.length - counts.length;
  return ([["right", "right"], ["wrong", "wrong"], ["blank", "blank"], ["judge", "no mark yet"]] as const)
    .map(([m, words]) => [counts.filter((q) => (rows[q.id].mark === "working" ? "wrong" : rows[q.id].mark) === m).length, words] as const)
    .filter(([n]) => n)
    .map(([n, words]) => `${mark && words === "right" && out ? `${n} of ${counts.length}` : n} ${words}`)
    .concat(out ? [`${out} left out of the marks`] : [])
    .join(" · ");
};

export function CheckTable({ items, rows, at, focus, off, leave, shapes, onShape, isDirty, onType, onSave, onMark, onUnlock }: {
  items: Q[]; rows: Rows;
  /** the row in focus, and the answer the address named (its group opens) */
  at?: string; focus?: string;
  /** nothing may be written now (a page that may be another child's; the paper just signed off) */
  off: boolean;
  /** this person may leave a question out of the marks of the whole assessment, and put it back: the assessment, this paper, how it is named, how many children */
  leave?: { key: string; paper: string; words: string; children: number };
  shapes: Record<string, Shape>; onShape: (page: string, w: number, h: number) => void;
  /** whether a row holds a reading typed and not yet saved, as it stands this instant (a save just asked for has already taken it) */
  isDirty: (id: string) => boolean;
  onType: (q: Q, value: string) => void; onSave: (q: Q, wrote: string, blank?: boolean) => void; onMark: (q: Q, mark: Said) => void; onUnlock: (q: Q) => void;
}) {
  const [dialog, setDialog] = useState<Q | null>(null);
  const [away, setAway] = useState<Record<string, string>>({});
  const putIt = async (q: Q) => {
    setAway((a) => ({ ...a, [q.id]: "" }));
    try {
      const r = await putBack({ key: leave!.key, paper: leave!.paper, answer: q.id });
      if (!r.ok) setAway((a) => ({ ...a, [q.id]: r.error }));
    } catch {
      setAway((a) => ({ ...a, [q.id]: "Nothing was put back. Try again." }));
    }
  };
  const waiting = items.filter((q) => q.waits);
  const settled = items.filter((q) => !q.waits);
  // a settled answer another person has since said something of is not left folded away: its group opens, and stays open
  const [moved, setMoved] = useState(false);
  if (!moved && settled.some((q) => rows[q.id].note === CHANGED)) setMoved(true);
  // only a signed-off answer is read-only, until a person opens it from the row's "⋯"; every other number's box is open to be typed in
  const locked = (q: Q) => off || (q.signedOff && !rows[q.id].unlocked);
  /** The keyboard goes on to the next row of the same group (the next answer that waits), where there is one. */
  const goNext = (from: HTMLElement) => {
    let next = from.closest("tr")?.nextElementSibling;
    while (next && !next.matches("tr[data-q]")) next = next.nextElementSibling;
    next?.querySelector<HTMLInputElement>("input[data-fix]:not(:disabled)")?.focus();
  };
  /** A fix typed and left (Enter or leaving the box) is saved; a fix cleared puts the system's reading back. Returns whether the row is settled. */
  const settle = (q: Q, wrote: string): boolean => {
    if (wrote) onSave(q, wrote);
    else if (!couldNot(q)) onSave(q, q.system.trim(), !q.system.trim());
    else return false;
    return true;
  };
  const typed = (q: Q) => (e: RKeyboardEvent<HTMLInputElement>) => {
    const row = rows[q.id];
    if (e.key === "Enter") {
      // Enter says "this is what is written" of this row, and goes on to the next row: it never signs the paper off. An untouched box writes nothing.
      e.preventDefault();
      if (row.dirty && !settle(q, e.currentTarget.value.trim())) return;
      goNext(e.currentTarget);
    } else if (e.key === "Escape") {
      // the box goes back to what it held; nothing is saved
      if (row.dirty) onType(q, row.kept);
    } else if ((e.key === "b" || e.key === "B") && !row.byHand && !e.altKey && !e.ctrlKey && !e.metaKey) {
      // B is no digit, so a number's box never takes it as a letter (in a sentence it is one). In an empty box it says the child wrote nothing.
      e.preventDefault();
      if (!e.currentTarget.value) onMark(q, "blank");
    }
  };
  const cut = (q: Q) => {
    const shape = shapes[pageOf(q)];
    if (q.waits?.words === "not found on the photo") return <span className="b-muted">—<span className="b-vh"> No cut-out: question {q.label} was not found on the photo</span></span>;
    if (!q.outlined || !q.box || shape?.none) return <span className="b-caption">on the page</span>;
    return <Cut src={`/api/scan/${pageOf(q)}`} box={q.box} shape={shape} label={`What the child wrote for question ${q.label}, cut from the photograph`} onLoad={(e) => onShape(pageOf(q), e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} />;
  };
  // one line a row (4 Dec 2026: "looks unclean and chaotic"): nothing in a cell wraps, a number is right-aligned in tabular figures,
  // and the box and every button of a row are one height
  // what ⋯ offers: nothing on a page that may not be written now
  const canCorrect = (q: Q) => !q.byHand && q.signedOff && locked(q);
  const menu = (q: Q) => !off && (!!leave || canCorrect(q));
  const more = (q: Q) =>
    menu(q) ? (
      <Menu label={`More for question ${q.label}`} data-menu={canCorrect(q) ? "" : undefined}>
        {leave ? (
          <Button type="button" variant="secondary" onClick={(e) => { e.currentTarget.closest("details")!.open = false; if (q.leftOut) void putIt(q); else setDialog(q); }}>
            {q.leftOut ? `Put question ${q.label} back in the marks` : `Leave question ${q.label} out of the marks…`}
          </Button>
        ) : null}
        {canCorrect(q) ? <Button type="button" variant="secondary" onClick={(e) => { e.currentTarget.closest("details")!.open = false; onUnlock(q); }} data-correct="">Correct this answer<span className="b-vh"> (question {q.label})</span></Button> : null}
      </Menu>
    ) : null;
  const columns: Column<Q>[] = [
    { key: "q", label: "Q", num: true, width: "3rem", keep: true, value: (q) => q.label, cell: (q) => <span className="whitespace-nowrap">{q.label}</span> },
    // Question (7.5 to 5 rem), Result (10.25 to 9.5) and Action (8 to 7.25) narrowed so the eight columns fit a 1280 laptop without a sideways scroll (u137)
    { key: "asks", label: "Question", width: "5rem", keep: true, value: (q) => q.asks },
    {
      // left, not right: the answer finishes the question's sentence, so it sits next to the question's last word
      key: "answer", label: "Correct\u00a0answer", width: "7.5rem", keep: true, value: (q) => q.answer,
      cell: (q) => (q.answer == null ? <span className="b-caption whitespace-nowrap">yours to judge</span> : <b className="tabular-nums">{q.answer}</b>),
    },
    { key: "cut", label: "Child\u00a0wrote", width: "5rem", keep: true, value: () => null, cell: cut },
    {
      // what the system read, shown and never typed in: its number, "blank", or "could not read" where a box with writing in it gave it nothing
      key: "system", label: "System\u00a0read", num: true, width: "6rem", keep: true, value: (q) => q.system || (couldNot(q) ? "could not read" : "blank"),
      // words ("could not read", a sentence it read) take more than one line: on one they ran over the Fix box beside it (the walk, 28 Dec 2026)
      cell: (q) => <span className={`tabular-nums ${q.system && !q.byHand ? "" : "whitespace-normal"}`} data-system-read="">{q.system || (couldNot(q) ? "could not read" : "blank")}</span>,
    },
    {
      key: "fix", label: "Fix\u00a0reading", num: true, width: "7rem", keep: true, line: true, value: (q) => rows[q.id].value,
      cell: (q) => {
        const row = rows[q.id];
        return (
          <>
            <input
              className={`input scroll-mb-48 tabular-nums max-lg:scroll-mt-[45vh] lg:!h-8 lg:!py-0 ${row.byHand ? "!w-full" : "!w-16 text-right"}`}
              type="text"
              inputMode={row.byHand ? "text" : "numeric"}
              maxLength={40}
              placeholder={noReading(q, row) ? "type it" : "—"}
              aria-label={`Fix the reading of question ${q.label}`}
              aria-invalid={row.error ? true : undefined}
              aria-describedby={`said-${q.id} says-${q.id}`}
              value={row.value}
              disabled={locked(q)}
              data-fix=""
              onChange={(e) => onType(q, e.target.value)}
              onBlur={(e) => {
                if (isDirty(q.id)) settle(q, e.target.value.trim());
              }}
              onKeyDown={typed(q)}
            />
            {row.dirty && !locked(q) ? <div className="b-caption whitespace-nowrap" data-hint="">Enter saves · Esc puts back {row.kept || "nothing"}</div> : null}
            {/* a row the reader only guessed at says why in full, under the box it asks about: to a screen reader, not as a line breaking the table */}
            {q.waits?.doubt ? <div className="b-vh" id={`says-${q.id}`} data-sentence="">Question {q.label}: {q.says}</div> : null}
          </>
        );
      },
    },
    {
      // the engine's mark of the reading against the correct answer: shown, never pressed, and never worked out here
      key: "result", label: "Result", status: true, width: "9.5rem", keep: true, value: (q) => rows[q.id].mark,
      cell: (q) => {
        const row = rows[q.id];
        // what a person did of the row, said in full: a fix says what the system had read
        const fixed = row.misread && !row.dirty ? (couldNot(q) ? "You read it: the system could not." : `You fixed it: the system read ${q.system || "blank"}.`) : "";
        // the row nobody has said anything of yet: a box with no reading needs one, a guess says to glance, any other says why it waits
        const open = q.waits && !row.said;
        const needs = open && !row.byHand && noReading(q, row);
        const why = q.waits ? (unmarked(q, rows) ? "Type a number" : (WHY[q.waits.words] ?? q.waits.words)) : "";
        return (
          <>
            <span className="whitespace-nowrap" title={q.leftOut ? "Left out of the marks" : WORDS[row.mark]} aria-live="polite" aria-busy={row.busy}>
              {q.leftOut ? <Tag of="quiet">Left out of the marks</Tag> : <Tag of={RESULT[row.mark].of}><span aria-hidden="true">{RESULT[row.mark].shows}</span><span className="b-vh" data-chip="">{WORDS[row.mark]}</span></Tag>}
            </span>
            {/* under the chip: what went wrong with a save, else that it is being saved, else what the person did, else why the row waits */}
            <span className="block" id={`said-${q.id}`} data-reason="">
              {row.error ? (
                <span role="alert" className="text-[var(--state-late)]" data-mark-error="">{row.error}</span>
              ) : row.busy ? (
                <span className="b-caption">saving…</span>
              ) : q.leftOut ? (
                <span className="b-caption block" data-left-out="">
                  By {q.leftOut.by}, {q.leftOut.on}: {q.leftOut.words}.{" "}
                  {leave && !off ? <Button type="button" variant="link" size="xs" onClick={() => putIt(q)}>Put back</Button> : null}
                  {away[q.id] ? <span role="alert" className="block text-[var(--state-late)]">{away[q.id]}</span> : null}
                </span>
              ) : row.note || fixed ? (
                <span className="b-caption block" data-note="">{row.note || fixed}</span>
              ) : open ? (
                <>
                  <span className="whitespace-nowrap" title={q.waits!.doubt ? UNSURE : q.says} data-why=""><Tag of={needs ? "late" : q.waits!.tone}>{needs ? "Needs a reading" : why}</Tag></span>
                  {needs ? <span className="b-caption block">{NEEDS}</span> : q.waits!.doubt && q.system && !row.byHand ? <span className="b-vh">{UNSURE}</span> : null}
                </>
              ) : null}
              {q.waits && !q.waits.doubt ? <span className="b-vh" data-says="">Question {q.label}: {q.says}</span> : null}
            </span>
          </>
        );
      },
    },
    {
      // a tick or a sentence has four buttons here: two a line, not a stack of four
      key: "action", label: "Action", width: items.some((q) => rows[q.id].byHand) ? "9.5rem" : "7.25rem", keep: true, value: () => null,
      cell: (q) => {
        const row = rows[q.id];
        const forQ = <span className="b-vh"> for question {q.label}</span>;
        if (row.byHand) {
          // the press saves what is typed before it marks (usePaperRows), so the box is not left first: saved twice, the row changed under the pointer
          const button = (b: { mark: Said; state: string; glyph: string; words: string }) => (
            <button key={b.mark} type="button" className={b.mark === "working" ? `${BTN} !whitespace-normal !py-[var(--space-0)] text-left` : BTN} data-state={b.state} aria-pressed={row.mark === b.mark} disabled={locked(q)} onMouseDown={(e) => e.preventDefault()} onClick={() => onMark(q, b.mark)} data-mark-btn={b.mark}>
              <span><span aria-hidden="true">{b.glyph}</span> {b.words}{forQ}</span>
            </button>
          );
          // signed off, its mark is evidence, and no press here writes evidence again: the buttons are shown and off
          return (
            <>
            <span className="flex flex-wrap gap-1" role="group" aria-label={`Mark question ${q.label}`} title={q.signedOff ? "Signed off: the mark of a tick or a sentence cannot be changed here" : undefined}>
              {BUTTONS.map((b) => button(b))}
              {button({ mark: "working", state: "late", glyph: "✕", words: "Wrong, with working" })}
            </span>
            {more(q)}
            </>
          );
        }
        // a number's row has nothing to press (ADR 0160): only ⋯
        return more(q);
      },
    },
  ];
  return (
    <>
    <DataTable
      label="The answers on this paper"
      columns={columns}
      rows={items}
      rowKey={(q) => q.id}
      dense
      tableClass="check-table"
      more={{ page: 1, href: () => "" }}
      folds={
        waiting.length
          ? [
              { key: "wait", open: true, rows: waiting, head: <><b>{waiting.length} need your eye</b> <span className="b-muted">in page order</span></> },
              ...(settled.length
                ? [{ key: moved ? "settled, one changed" : "settled", open: moved || settled.some((q) => q.id === focus || q.leftOut), rows: settled, head: <><b>{settled.filter((q) => !q.leftOut).length} read and marked by the system</b> <span className="b-muted">{tally(settled, rows)}</span></> }]
                : []),
            ]
          : [...new Set(items.map((q) => q.page))].sort((a, b) => a - b).map((p) => {
              const qs = items.filter((q) => q.page === p);
              return { key: `page ${p}`, open: true, rows: qs, head: <b>{qs.length === 1 ? `Page ${p} · question ${qs[0].label}` : `Page ${p} · questions ${qs[0].label}–${qs[qs.length - 1].label}`}</b> };
            })
      }
      extras={{
        attrs: (q) => ({ "data-q": q.id, "data-mark": rows[q.id].mark, id: `a-${q.id}`, ...(q.leftOut ? { "data-left-out": "" } : {}), ...(q.id === at || q.leftOut ? { ...(q.id === at ? { "aria-current": "true" } : {}), className: `${q.id === at ? IN_FOCUS : ""} ${q.leftOut ? "text-[color:var(--ink-muted)]" : ""}` } : {}) }),
      }}
    />
    {dialog && leave ? <LeaveOut q={dialog} assessment={leave.key} paper={leave.paper} words={leave.words} count={leave.children} onClose={() => setDialog(null)} /> : null}
    </>
  );
}
