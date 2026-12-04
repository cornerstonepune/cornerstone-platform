"use client";
import { useState, type KeyboardEvent as RKeyboardEvent } from "react";
import { DataTable } from "@/components/data-table";
import type { Column } from "@/lib/ux-rules";
import type { Mark as Said } from "./mark-action";
import { CHANGED, type Mark, type Q, type Rows } from "./check-rows";
import { Cut, type Shape } from "./paper-picture";
import { Tag } from "./tag";

// The Check table (S22 C1; ADR 0137 as amended 4 Dec 2026): one row an answer. The answers that wait come first, in page order, the ones
// the system settled folded under one line. A number's row asks one thing, is the system's reading what the child wrote: the question,
// the correct answer, the child's writing cut out of the photograph, the reading in a box a person may type over, the result code gives
// that reading (shown, never pressed), and the action: Reading correct or Blank on a row that waits, a "⋯" menu on one that does not.
// Only a tick or a sentence, which code cannot mark, has Right, Wrong and Wrong with working.
const WORDS: Record<Mark, string> = { right: "Right", wrong: "Wrong", working: "Wrong, with working", blank: "Blank", judge: "no mark yet" };
const RESULT: Record<Exclude<Mark, "judge">, { of: "ok" | "late" | "quiet"; glyph: string }> = {
  right: { of: "ok", glyph: "✓" }, wrong: { of: "late", glyph: "✕" }, working: { of: "late", glyph: "✕" }, blank: { of: "quiet", glyph: "○" },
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
  // a signed-off answer, and a number the system settled, are read-only until a person opens them from the row's "⋯"
  const locked = (q: Q) => off || ((q.signedOff || (!q.waits && !rows[q.id].byHand)) && !rows[q.id].unlocked);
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
      if (wrote && (row.dirty || !row.said)) onSave(q, wrote);
      if (!wrote) return;
      goNext(e.currentTarget);
    } else if ((e.key === "b" || e.key === "B") && !row.byHand && !e.altKey && !e.ctrlKey && !e.metaKey) {
      // B is no digit, so a number's box never takes it as a letter (in a sentence it is one). It says blank only of an answer that waits,
      // or of one a person has opened to change.
      e.preventDefault();
      if (q.waits || row.unlocked) onMark(q, "blank");
    }
  };
  const cut = (q: Q) => {
    const shape = shapes[pageOf(q)];
    if (q.waits?.words === "not found on the photo") return <span className="b-muted">—<span className="b-vh"> No cut-out: question {q.label} was not found on the photo</span></span>;
    if (!q.outlined || !q.box || shape?.none) return <span className="b-caption">on the page</span>;
    return <Cut src={`/api/scan/${pageOf(q)}`} box={q.box} shape={shape} label={`What the child wrote for question ${q.label}, cut from the photograph`} onLoad={(e) => onShape(pageOf(q), e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} />;
  };
  const columns: Column<Q>[] = [
    { key: "q", label: "Q", num: true, width: "2.5rem", keep: true, value: (q) => q.label },
    { key: "asks", label: "Question", width: "5.5rem", keep: true, value: (q) => q.asks },
    {
      key: "answer", label: "Correct answer", width: "4rem", keep: true, value: (q) => q.answer,
      cell: (q) => (q.answer == null ? <span className="b-caption">yours to judge</span> : <b>{q.answer}</b>),
    },
    { key: "cut", label: "Child wrote", width: "5.5rem", keep: true, value: () => null, cell: cut },
    {
      key: "read", label: "System read", width: "4.5rem", keep: true, value: (q) => rows[q.id].value,
      cell: (q) => {
        const row = rows[q.id];
        return (
          <>
            <input
              className={`input scroll-mb-48 max-lg:scroll-mt-[45vh] ${row.byHand ? "!w-full" : "!w-16"}`}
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
            {/* a row the reader only guessed at says why in full, under the box it asks about: to a screen reader, not as a line breaking the table */}
            {q.waits?.doubt ? <div className="b-vh" id={`says-${q.id}`} data-sentence="">Question {q.label}: {q.says}</div> : null}
          </>
        );
      },
    },
    {
      // the engine's mark of the reading against the correct answer: shown, never pressed, and never worked out here
      key: "result", label: "Result", status: true, width: "5.5rem", keep: true, value: (q) => rows[q.id].mark,
      cell: (q) => {
        const row = rows[q.id];
        return (
          <span className={row.mark === "working" ? undefined : "whitespace-nowrap"} aria-live="polite" aria-busy={row.busy}>
            {row.mark === "judge" ? (
              <span className="b-muted">— <span className="b-vh" data-chip="">{WORDS.judge}</span></span>
            ) : (
              <Tag of={RESULT[row.mark].of}><span aria-hidden="true">{RESULT[row.mark].glyph} </span><span data-chip="">{WORDS[row.mark]}</span></Tag>
            )}
          </span>
        );
      },
    },
    {
      key: "action", label: "Action", width: "10.5rem", keep: true, value: () => null,
      cell: (q) => {
        const row = rows[q.id];
        const wrote = row.value.trim();
        const forQ = <span className="b-vh"> for question {q.label}</span>;
        const shut = (e: { currentTarget: HTMLElement }) => e.currentTarget.closest("details")?.removeAttribute("open");
        // a row that does not wait is changed from its "⋯": a signed-off one by Correct this answer, as new evidence
        const menu = locked(q) && !off ? (
          <details data-menu="">
            <summary className="btn secondary list-none [&::-webkit-details-marker]:hidden" aria-label={`Change question ${q.label}`}>⋯</summary>
            <span className="mt-1 grid justify-items-start gap-1">
              {q.signedOff ? (
                <button type="button" className="btn secondary whitespace-nowrap" onClick={() => onUnlock(q)} data-correct="">Correct this answer<span className="b-vh"> (question {q.label})</span></button>
              ) : (
                <>
                  <button type="button" className="btn secondary whitespace-nowrap" onClick={() => onUnlock(q)} data-change="">Change the reading{forQ}</button>
                  <button type="button" className={BTN} data-state="quiet" onClick={(e) => { shut(e); onMark(q, "blank"); }} data-mark-btn="blank"><span aria-hidden="true">○</span> Blank{forQ}</button>
                </>
              )}
            </span>
          </details>
        ) : null;
        if (row.byHand) {
          const button = (b: { mark: Said; state: string; glyph: string; words: string }, more = "") => (
            <button key={b.mark} type="button" className={`${BTN} ${more}`} data-state={b.state} aria-pressed={row.mark === b.mark} disabled={locked(q)} onClick={() => onMark(q, b.mark)} data-mark-btn={b.mark}>
              <span aria-hidden="true">{b.glyph}</span> {b.words}{forQ}
            </button>
          );
          return (
            <span className="flex flex-wrap gap-1" role="group" aria-label={`Mark question ${q.label}`}>
              {BUTTONS.map((b) => button(b))}
              {button({ mark: "working", state: "late", glyph: "✕", words: "Wrong, with working" }, "b-caption")}
              {menu}
            </span>
          );
        }
        if (menu) return menu;
        // nothing read and nothing typed: there is no reading to call correct
        const none = !wrote && !row.blank;
        return (
          <span className="flex flex-wrap gap-1" role="group" aria-label={`Question ${q.label}`}>
            <button type="button" className={BTN} data-state="quiet" aria-pressed={row.said && !row.dirty && !row.blank} disabled={off || none} onClick={() => onSave(q, wrote, !wrote)} data-accept="">
              <span aria-hidden="true">✓</span> Reading correct{forQ}
            </button>
            <button type="button" className={BTN} data-state="quiet" aria-pressed={row.said && !row.dirty && row.blank} disabled={off} onClick={() => onMark(q, "blank")} data-mark-btn="blank">
              <span aria-hidden="true">○</span> Blank{forQ}
            </button>
            {none && !off ? <span className="b-caption basis-full">Type what the child wrote, or press Blank</span> : null}
          </span>
        );
      },
    },
    {
      key: "why", label: "Why", width: "5rem", keep: true, value: (q) => q.waits?.words,
      cell: (q) => {
        const row = rows[q.id];
        return (
          <span className="grid justify-items-start gap-1" id={`said-${q.id}`}>
            {q.waits ? <span title={q.says} data-why=""><Tag of={q.waits.tone}>{q.waits.words}</Tag></span> : null}
            {row.busy ? <span className="b-caption">saving…</span> : null}
            {row.note ? <span className="b-caption" data-note="">{row.note}</span> : null}
            {row.error ? <span role="alert" className="text-[var(--state-late)]" data-mark-error="">{row.error}</span> : null}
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
      more={{ page: 1, href: () => "" }}
      folds={[
        ...(waiting.length ? [{ key: "wait", open: true, rows: waiting, head: <><b>{waiting.length} need your eye</b> <span className="b-muted">in page order</span></> }] : []),
        ...(settled.length
          ? [{ key: moved ? "settled, one changed" : "settled", open: moved || settled.some((q) => q.id === focus), rows: settled, head: <><b>{settled.length} read and marked by the system</b> <span className="b-muted">{tally(settled, rows)}</span></> }]
          : []),
      ]}
      extras={{
        attrs: (q) => ({ "data-q": q.id, "data-mark": rows[q.id].mark, id: `a-${q.id}`, ...(q.id === at ? { "aria-current": "true", className: IN_FOCUS } : {}) }),
      }}
    />
  );
}
