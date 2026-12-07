"use client";
import { useState, type KeyboardEvent as RKeyboardEvent } from "react";
import { DataTable } from "@/components/data-table";
import type { Column } from "@/lib/ux-rules";
import type { Mark as Said } from "./mark-action";
import { CHANGED, type Mark, type Q, type Rows } from "./check-rows";
import { Cut, type Shape } from "./paper-picture";
import { Tag } from "./tag";

// The Check table (S22 C1; ADR 0137 as amended 4 Dec 2026): one row an answer. The answers that wait come first, in page order, the ones
// the system settled folded under one line; with nothing waiting, the rows show by page, each page under its own open heading. A number's row asks one thing, is the system's reading what the child wrote: the question,
// the correct answer, the child's writing cut out of the photograph, the reading in a box a person may type over, the result code gives
// that reading (shown, never pressed), and the action: Reading correct or Blank on a row that waits, a "⋯" menu on one that does not.
// Only a tick or a sentence, which code cannot mark, has Right, Wrong and Wrong with working.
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
const BTN = "btn secondary whitespace-nowrap !gap-[var(--space-1)] !border-[var(--c)] !bg-[var(--cb)] !px-[var(--space-2)] !text-[var(--c)] aria-pressed:!bg-[var(--c)] aria-pressed:!text-[var(--panel)]";
const IN_FOCUS = "!bg-[var(--highlight)] [&>td]:!bg-[var(--highlight)]";
const pageOf = (q: Q) => `${q.capture}/${q.page}`;

/** A number of which a person typed something code cannot mark (a "?"): it waits for a number, never for Right or Wrong. */
export const unmarked = (q: Q, rows: Rows) => !rows[q.id].byHand && rows[q.id].mark === "judge" && !rows[q.id].dirty && (rows[q.id].said || q.waits?.words === "yours to mark");

/** "5 right · 2 wrong": how a group of rows stands by the marks they hold now. */
export const tally = (qs: Q[], rows: Rows) =>
  ([["right", "right"], ["wrong", "wrong"], ["blank", "blank"], ["judge", "no mark yet"]] as const)
    .map(([m, words]) => [qs.filter((q) => (rows[q.id].mark === "working" ? "wrong" : rows[q.id].mark) === m).length, words] as const)
    .filter(([n]) => n)
    .map(([n, words]) => `${n} ${words}`)
    .join(" · ");

export function CheckTable({ items, rows, at, focus, off, shapes, onShape, isDirty, onType, onSave, onMark, onUnlock }: {
  items: Q[]; rows: Rows;
  /** the row in focus, and the answer the address named (its group opens) */
  at?: string; focus?: string;
  /** nothing may be written now (a page that may be another child's; the paper just signed off) */
  off: boolean;
  shapes: Record<string, Shape>; onShape: (page: string, w: number, h: number) => void;
  /** whether a row holds a reading typed and not yet saved, as it stands this instant (a save just asked for has already taken it) */
  isDirty: (id: string) => boolean;
  onType: (q: Q, value: string) => void; onSave: (q: Q, wrote: string, blank?: boolean) => void; onMark: (q: Q, mark: Said) => void; onUnlock: (q: Q) => void;
}) {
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
    next?.querySelector<HTMLInputElement>("input[data-reading]:not(:disabled)")?.focus();
  };
  const typed = (q: Q) => (e: RKeyboardEvent<HTMLInputElement>) => {
    const row = rows[q.id];
    if (e.key === "Enter") {
      // Enter says "this is what is written" of this row, and goes on to the next row: it never signs the paper off
      e.preventDefault();
      const wrote = e.currentTarget.value.trim();
      // an untouched settled box saves nothing: Enter only walks on
      const owes = row.dirty || (q.waits && !row.said);
      if (wrote && owes) onSave(q, wrote);
      // an empty box that is being typed in or waits stays: it needs a reading or Blank
      if (!wrote && owes) return;
      goNext(e.currentTarget);
    } else if (e.key === "Escape") {
      // the box goes back to what it held; nothing is saved
      if (row.dirty) onType(q, row.kept);
    } else if ((e.key === "b" || e.key === "B") && !row.byHand && !e.altKey && !e.ctrlKey && !e.metaKey) {
      // B is no digit, so a number's box never takes it as a letter (in a sentence it is one). It says blank only of an answer that waits,
      // or of any open box.
      e.preventDefault();
      if (!locked(q)) onMark(q, "blank");
    }
  };
  const cut = (q: Q) => {
    const shape = shapes[pageOf(q)];
    if (q.waits?.words === "not found on the photo") return <span className="b-muted">—<span className="b-vh"> No cut-out: question {q.label} was not found on the photo</span></span>;
    if (!q.outlined || !q.box || shape?.none) return <span className="b-caption whitespace-nowrap">on the page</span>;
    return <Cut src={`/api/scan/${pageOf(q)}`} box={q.box} shape={shape} label={`What the child wrote for question ${q.label}, cut from the photograph`} onLoad={(e) => onShape(pageOf(q), e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} />;
  };
  // one line a row (4 Dec 2026: "looks unclean and chaotic"): nothing in a cell wraps, a number is right-aligned in tabular figures,
  // and the box and every button of a row are one height
  const columns: Column<Q>[] = [
    { key: "q", label: "Q", num: true, width: "3rem", keep: true, value: (q) => q.label, cell: (q) => <span className="whitespace-nowrap">{q.label}</span> },
    { key: "asks", label: "Question", width: "10rem", keep: true, value: (q) => q.asks, cell: (q) => <span className="block truncate" title={q.asks}>{q.asks}</span> },
    {
      // left, not right: the answer finishes the question's sentence, so it sits next to the question's last word
      key: "answer", label: "Correct\u00a0answer", width: "6rem", keep: true, value: (q) => q.answer,
      cell: (q) => (q.answer == null ? <span className="b-caption whitespace-nowrap">yours to judge</span> : <b className="tabular-nums">{q.answer}</b>),
    },
    { key: "cut", label: "Child\u00a0wrote", width: "5rem", keep: true, value: () => null, cell: cut },
    {
      key: "read", label: "System read · type to fix", num: true, width: "5.5rem", keep: true, value: (q) => rows[q.id].value,
      cell: (q) => {
        const row = rows[q.id];
        return (
          <>
            <span className={row.byHand ? "relative block" : "relative inline-block"}>
              {locked(q) || row.byHand ? null : <span className="b-muted pointer-events-none absolute left-1 top-1/2 -translate-y-1/2" aria-hidden="true">✎</span>}
              <input
              className={`input scroll-mb-48 tabular-nums max-lg:scroll-mt-[45vh] lg:!h-8 lg:!py-0 ${row.byHand ? "!w-full" : "!w-16 !pl-5 text-right"}`}
              type="text"
              inputMode={row.byHand ? "text" : "numeric"}
              maxLength={40}
              aria-label={`What the child wrote for question ${q.label}`}
              aria-invalid={row.error ? true : undefined}
              aria-describedby={`said-${q.id} says-${q.id}`}
              value={row.value}
              disabled={locked(q)}
              data-reading=""
              onChange={(e) => onType(q, e.target.value)}
              onBlur={(e) => {
                const wrote = e.target.value.trim();
                if (isDirty(q.id) && wrote) onSave(q, wrote);
              }}
              onKeyDown={typed(q)}
              />
            </span>
            {row.dirty && !locked(q) ? <div className="b-caption whitespace-nowrap" data-hint="">Enter saves · Esc puts back {row.kept || "nothing"}</div> : null}
            {/* a row the reader only guessed at says why in full, under the box it asks about: to a screen reader, not as a line breaking the table */}
            {q.waits?.doubt ? <div className="b-vh" id={`says-${q.id}`} data-sentence="">Question {q.label}: {q.says}</div> : null}
          </>
        );
      },
    },
    {
      // the engine's mark of the reading against the correct answer: shown, never pressed, and never worked out here
      key: "result", label: "Result", status: true, width: "10.25rem", keep: true, value: (q) => rows[q.id].mark,
      cell: (q) => {
        const row = rows[q.id];
        // that another person changed it is said whole; what this person did is one line, whole in its title
        const whole = row.note === CHANGED;
        const why = q.waits ? (unmarked(q, rows) ? "Type a number" : (WHY[q.waits.words] ?? q.waits.words)) : "";
        return (
          <>
            <span className="whitespace-nowrap" title={WORDS[row.mark]} aria-live="polite" aria-busy={row.busy}>
              <Tag of={RESULT[row.mark].of}><span aria-hidden="true">{RESULT[row.mark].shows}</span><span className="b-vh" data-chip="">{WORDS[row.mark]}</span></Tag>
            </span>
            {/* one line under the chip: what went wrong with a save, else that it is being saved, else what the person did, else why the row waits */}
            <span className="block" id={`said-${q.id}`} data-reason="">
              {row.error ? (
                <span role="alert" className="text-[var(--state-late)]" data-mark-error="">{row.error}</span>
              ) : row.busy ? (
                <span className="b-caption">saving…</span>
              ) : row.note ? (
                <>
                  {row.misread && !whole ? <span data-misread=""><Tag of="late">Misread</Tag> </span> : null}
                  <span className={`b-caption block${whole ? "" : " truncate"}`} title={row.note} data-note="">{row.note}</span>
                </>
              ) : q.waits ? (
                <span className="whitespace-nowrap" title={q.says} data-why=""><Tag of={q.waits.tone}>{why}</Tag></span>
              ) : null}
              {q.waits && !q.waits.doubt ? <span className="b-vh" data-says="">Question {q.label}: {q.says}</span> : null}
            </span>
          </>
        );
      },
    },
    {
      key: "action", label: "Action", width: "14.75rem", keep: true, value: () => null,
      cell: (q) => {
        const row = rows[q.id];
        const wrote = row.value.trim();
        const forQ = <span className="b-vh"> for question {q.label}</span>;
        const shut = (e: { currentTarget: HTMLElement }) => e.currentTarget.closest("details")?.removeAttribute("open");
        if (row.byHand) {
          const button = (b: { mark: Said; state: string; glyph: string; words: string }) => (
            <button key={b.mark} type="button" className={BTN} data-state={b.state} aria-pressed={row.mark === b.mark} disabled={locked(q)} onClick={() => onMark(q, b.mark)} data-mark-btn={b.mark}>
              <span aria-hidden="true">{b.glyph}</span> {b.words}{forQ}
            </button>
          );
          // signed off, its mark is evidence, and no press here writes evidence again: the buttons are shown and off
          return (
            <span className="flex flex-wrap gap-1" role="group" aria-label={`Mark question ${q.label}`} title={q.signedOff ? "Signed off: the mark of a tick or a sentence cannot be changed here" : undefined}>
              {BUTTONS.map((b) => button(b))}
              {button({ mark: "working", state: "late", glyph: "✕", words: "Wrong, with working" })}
            </span>
          );
        }
        // a signed-off row is changed from its "⋯" by Correct this answer, as new evidence; a settled one has Blank there
        if (!off && (q.signedOff ? locked(q) : !q.waits && !unmarked(q, rows)))
          return (
            <details data-menu="">
              <summary className="btn secondary list-none [&::-webkit-details-marker]:hidden" aria-label={`Change question ${q.label}`}>⋯</summary>
              <span className="mt-1 flex flex-wrap gap-1">
                {q.signedOff ? (
                  <button type="button" className="btn secondary whitespace-nowrap" onClick={() => onUnlock(q)} data-correct="">Correct this answer<span className="b-vh"> (question {q.label})</span></button>
                ) : (
                  <button type="button" className={BTN} data-state="quiet" onClick={(e) => { shut(e); onMark(q, "blank"); }} data-mark-btn="blank"><span aria-hidden="true">○</span> Blank{forQ}</button>
                )}
              </span>
            </details>
          );
        // nothing read and nothing typed, or something typed that code cannot mark: there is no reading to call correct
        const none = (!wrote && !row.blank) || unmarked(q, rows);
        const first = unmarked(q, rows) ? "Type the number the child wrote, or press Blank" : "Type what the child wrote, or press Blank";
        return (
          <span className="flex gap-1" role="group" aria-label={`Question ${q.label}`}>
            <button type="button" className={BTN} data-state="quiet" aria-pressed={row.said && !row.dirty && !row.blank && !none} disabled={off || none} title={none ? first : undefined} onClick={() => onSave(q, wrote, !wrote)} data-accept="">
              <span aria-hidden="true">✓</span> Reading correct{forQ}{none ? <span className="b-vh">. {first}</span> : null}
            </button>
            <button type="button" className={BTN} data-state="quiet" aria-pressed={row.said && !row.dirty && row.blank} disabled={off} onClick={() => onMark(q, "blank")} data-mark-btn="blank">
              <span aria-hidden="true">○</span> Blank{forQ}
            </button>
          </span>
        );
      },
    },
  ];
  return (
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
                ? [{ key: moved ? "settled, one changed" : "settled", open: moved || settled.some((q) => q.id === focus), rows: settled, head: <><b>{settled.length} read and marked by the system</b> <span className="b-muted">{tally(settled, rows)}</span></> }]
                : []),
            ]
          : [...new Set(items.map((q) => q.page))].sort((a, b) => a - b).map((p) => {
              const qs = items.filter((q) => q.page === p);
              return { key: `page ${p}`, open: true, rows: qs, head: <b>{qs.length === 1 ? `Page ${p} · question ${qs[0].label}` : `Page ${p} · questions ${qs[0].label}–${qs[qs.length - 1].label}`}</b> };
            })
      }
      extras={{
        attrs: (q) => ({ "data-q": q.id, "data-mark": rows[q.id].mark, id: `a-${q.id}`, ...(q.id === at ? { "aria-current": "true", className: IN_FOCUS } : {}) }),
      }}
    />
  );
}
