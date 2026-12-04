"use client";
import { useState, type KeyboardEvent as RKeyboardEvent } from "react";
import { DataTable } from "@/components/data-table";
import { StatusChip, type State } from "@/components/status-chip";
import type { Column } from "@/lib/ux-rules";
import type { Mark as Said } from "./mark-action";
import { CHANGED, type Mark, type Q, type Rows } from "./check-rows";
import { Cut, type Shape } from "./paper-picture";
import { Tag } from "./tag";

// The Check table (S22 C1): one row an answer. The answers that wait come first, in page order, the ones the system settled folded under one
// line. A row shows the child's writing cut out of the photograph, the reading in a box a person may type over, the mark the engine gives
// that reading, and why it waits. A row the reader only guessed at says so in a sentence under it, and takes one act of its own.
const CHIP: Record<Mark, { state: State; words: string }> = {
  right: { state: "right", words: "Right" },
  wrong: { state: "wrong", words: "Wrong" },
  working: { state: "wrong", words: "Wrong, with working" },
  blank: { state: "blank", words: "Blank" },
  judge: { state: "waiting", words: "no mark yet" },
};
const BUTTONS: { mark: Said; words: string }[] = [
  { mark: "right", words: "Right" },
  { mark: "wrong", words: "Wrong" },
  { mark: "working", words: "Wrong with working" },
];
const IN_FOCUS = "!bg-[var(--highlight)] [&>td]:!bg-[var(--highlight)]";
const pageOf = (q: Q) => `${q.capture}/${q.page}`;

/** "5 right · 2 wrong": how a group of rows stands by the marks they hold now. */
export const tally = (qs: Q[], rows: Rows) =>
  ([["right", "right"], ["wrong", "wrong"], ["blank", "blank"], ["judge", "no mark yet"]] as const)
    .map(([m, words]) => [qs.filter((q) => (rows[q.id].mark === "working" ? "wrong" : rows[q.id].mark) === m).length, words] as const)
    .filter(([n]) => n)
    .map(([n, words]) => `${n} ${words}`)
    .join(" · ");

export function CheckTable({ items, rows, at, focus, off, shapes, onShape, isDirty, onType, onSave, onJudge, onUnlock }: {
  items: Q[]; rows: Rows;
  /** the row in focus, and the answer the address named (its group opens) */
  at?: string; focus?: string;
  /** nothing may be written now (a page that may be another child's; the paper just signed off) */
  off: boolean;
  shapes: Record<string, Shape>; onShape: (page: string, w: number, h: number) => void;
  /** whether a row holds a reading typed and not yet saved, as it stands this instant (a save just asked for has already taken it) */
  isDirty: (id: string) => boolean;
  onType: (q: Q, value: string) => void; onSave: (q: Q, wrote: string, blank?: boolean) => void; onJudge: (q: Q, mark: Said) => void; onUnlock: (q: Q) => void;
}) {
  const waiting = items.filter((q) => q.waits);
  const settled = items.filter((q) => !q.waits);
  // a settled answer another person has since said something of is not left folded away: its group opens, and stays open
  const [moved, setMoved] = useState(false);
  if (!moved && settled.some((q) => rows[q.id].note === CHANGED)) setMoved(true);
  // a signed-off answer is read-only until a person presses Correct this answer on its row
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
      if (wrote && (row.dirty || !row.said)) onSave(q, wrote);
      if (!wrote) return;
      goNext(e.currentTarget);
    } else if ((e.key === "b" || e.key === "B") && !row.byHand && !e.altKey && !e.ctrlKey && !e.metaKey) {
      // B is no digit, so a number's box never takes it as a letter (in a sentence it is one). It says blank only of an answer that waits,
      // or of a signed-off one a person has opened to correct: on a settled answer, which shows no Blank, it does nothing.
      e.preventDefault();
      if (q.waits || row.unlocked) onSave(q, "", true);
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
    {
      key: "answer", label: "Right answer", width: "5rem", keep: true, value: (q) => q.answer ?? q.question,
      cell: (q) => <><b>{q.answer ?? "yours to judge"}</b> <span className="b-caption">{q.question}</span></>,
    },
    { key: "cut", label: "Child wrote", width: "7rem", keep: true, value: () => null, cell: cut },
    {
      key: "read", label: "Reading", width: "12.5rem", keep: true, value: (q) => rows[q.id].value,
      cell: (q) => {
        const row = rows[q.id];
        // the tick (4 Dec 2026: "shouldnt there be an actionable here ?") is Enter in the box, as a button: on every row that waits, until
        // it is said; once said the row says Done, and typing over it brings the tick back for the new reading
        const wrote = row.value.trim();
        const ticks = !!q.waits && (!row.said || row.dirty);
        const nothing = !wrote && !row.blank;
        return (
          <span className="flex flex-wrap items-center gap-1">
            <input
              className={`input scroll-mb-48 max-lg:scroll-mt-[45vh] ${row.byHand ? "!w-full" : "!w-16"}`}
              type="text"
              inputMode={row.byHand ? "text" : "numeric"}
              maxLength={40}
              aria-label={`What the child wrote for question ${q.label}`}
              aria-invalid={row.error ? true : undefined}
              aria-describedby={`said-${q.id}`}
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
            {ticks ? (
              <button
                type="button"
                className="btn shrink-0 whitespace-nowrap"
                disabled={locked(q) || nothing}
                aria-label={wrote ? `Yes, the child wrote ${wrote}` : nothing ? `Yes (type what the child wrote for question ${q.label} first)` : "Yes, the box is empty"}
                onClick={(e) => {
                  onSave(q, wrote, !wrote);
                  goNext(e.currentTarget);
                }}
                data-tick=""
              >
                ✓ Yes
              </button>
            ) : null}
            {q.waits && row.said && !row.dirty && row.mark !== "judge" ? <span className="whitespace-nowrap font-semibold text-[var(--state-ok)]" data-done="">✓ Done</span> : null}
            {(q.waits && !row.blank) || (q.signedOff && row.unlocked) ? (
              <button type="button" className="btn secondary shrink-0 whitespace-nowrap" disabled={locked(q)} onClick={() => onSave(q, "", true)} data-blank="">
                Blank<span className="b-vh"> for question {q.label}</span>
              </button>
            ) : null}
            {ticks && nothing && !locked(q) ? <span className="b-caption basis-full">Type what the child wrote, or press Blank</span> : null}
            {q.signedOff && !row.unlocked && !off ? (
              <button type="button" className="btn secondary whitespace-nowrap" onClick={() => onUnlock(q)} data-correct="">
                Correct this answer<span className="b-vh"> (question {q.label})</span>
              </button>
            ) : null}
          </span>
        );
      },
    },
    {
      key: "mark", label: "Mark", status: true, width: "6.5rem", keep: true, value: (q) => rows[q.id].mark,
      cell: (q) => {
        const row = rows[q.id];
        return (
          <span className="grid justify-items-center gap-1" aria-live="polite" aria-busy={row.busy}>
            <StatusChip state={CHIP[row.mark].state} words={CHIP[row.mark].words} round />
            {row.byHand && row.mark === "judge" ? (
              <span className="flex flex-wrap justify-center gap-1" role="group" aria-label={`Mark question ${q.label}`}>
                {BUTTONS.map((b) => (
                  <button key={b.mark} type="button" className="btn secondary" disabled={locked(q)} onClick={() => onJudge(q, b.mark)} data-mark-btn={b.mark}>{b.words}</button>
                ))}
              </span>
            ) : null}
          </span>
        );
      },
    },
    {
      key: "why", label: "Why it waits", width: "7.5rem", keep: true, value: (q) => q.waits?.words,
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
        // a row the reader only guessed at says why in full, under it, where a phone and a keyboard read it too: it takes one act of its own
        expand: (q) => (q.waits?.doubt ? <span className="b-caption" data-sentence="">Question {q.label}: {q.says}</span> : undefined),
      }}
    />
  );
}
