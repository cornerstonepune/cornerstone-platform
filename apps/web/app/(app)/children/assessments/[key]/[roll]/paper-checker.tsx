"use client";
import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/cards";
import Link from "@/components/link";
import { Notice } from "@/components/parts";
import { StatusChip } from "@/components/status-chip";
import { NO_PICTURE } from "@/lib/no-picture";
import { needs, usePaperRows, type Q } from "./check-rows";
import { CheckTable, tally } from "./check-table";
import { markAway } from "./mark-action";
import { Zoom, type Shape } from "./paper-picture";

export type { Q } from "./check-rows";

// Checking a paper on one page (S22 C1 to C7, ADR 0137 point 4): the page as photographed (paper-picture.tsx) beside one table
// (check-table.tsx), and what a person says of the answers (check-rows.ts). The row in focus is outlined on the picture, which moves to it by
// itself. One button accepts every row the reader stands behind as shown, signs the paper off and opens the next child's; a row the reader
// only guessed at takes one act of its own first.
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const pageOf = (q: Q) => `${q.capture}/${q.page}`;

export function PaperChecker({ items, paper, here, focus, lost, lostOn, side, place, next, signable, locked, unnamed }: {
  items: Q[]; paper: string;
  /** the paper's own address: more about one answer is that address with the answer named */
  here: string;
  /** the answer the address names: the row in focus when the page opens */
  focus?: string;
  /** a page of the paper the scan holds no photograph of, in the engine's words, and which page that is */
  lost?: string; lostOn?: string;
  /** what stands under the table: the child's other papers, the scan, where the paper leads */
  side?: React.ReactNode;
  /** "Paper 3 of 12 back", and the next paper back that is not signed off */
  place?: string; next?: { href: string; words: string };
  /** the paper is read and not yet signed off */
  signable: boolean;
  /** a page of it may be another child's: where a person says whose it is, before anything is written on it */
  locked?: string;
  /** its wrong answers no named mistake explains, each with where it is named: off this page's path, and no sign-off waits for them */
  unnamed?: { label: string; href: string }[];
}) {
  const waiting = items.filter((q) => q.waits);
  const settled = items.filter((q) => !q.waits);
  const first = items.find((q) => q.id === focus) ?? waiting[0];
  const [at, setAt] = useState<string | undefined>(first?.id);
  const [pageAt, setPageAt] = useState(first ? pageOf(first) : items[0] ? pageOf(items[0]) : "");
  const [shapes, setShapes] = useState<Record<string, Shape>>({});
  const wrap = useRef<HTMLDivElement>(null);
  const show = (id: string) => {
    const q = items.find((x) => x.id === id);
    if (!q) return;
    setAt(id);
    setPageAt(pageOf(q));
  };
  const { rows, patch, isDirty, save, press, signOff, signing, done, refused, why } = usePaperRows({ items, paper, next, onShow: show });
  const pages = [...new Set(items.map(pageOf))];
  const off = !!locked || (done && !!next);
  const shaped = (page: string, w: number, h: number, turn?: number) =>
    setShapes((s) => (s[page] && turn === undefined ? s : { ...s, [page]: { w, h, turn: turn ?? (w > h ? 270 : 0), none: w === NO_PICTURE.w && h === NO_PICTURE.h } }));

  // the row under the pointer, clicked or holding the keyboard's focus is the row in focus
  const pointed = (e: SyntheticEvent) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>("tr[data-q]")?.dataset.q;
    if (id && id !== at) show(id);
  };
  // the arrow keys walk the rows that are showing, from anywhere on the page where no other control holds the keyboard
  const step = (by: 1 | -1, from: Element | null) => {
    const trs = [...(wrap.current?.querySelectorAll<HTMLElement>("tbody:not([hidden]) > tr[data-q]") ?? [])];
    const box = (tr?: HTMLElement) => tr?.querySelector<HTMLInputElement>("input[data-reading]:not(:disabled)");
    const held = from?.closest<HTMLElement>("tr[data-q]");
    const here_ = held ? trs.indexOf(held) : -1;
    const cur = trs.findIndex((tr) => tr.dataset.q === at);
    // from the row that holds the keyboard; with the keyboard in no row yet it starts in the row in focus, where that row has a box to type in
    const to = here_ >= 0 ? trs[clamp(here_ + by, 0, trs.length - 1)] : box(trs[cur]) ? trs[cur] : trs[clamp(cur + by, 0, trs.length - 1)];
    if (!to) return false;
    const input = box(to);
    if (input) input.focus();
    else show(to.dataset.q!);
    return true;
  };
  const stepRef = useRef(step);
  useEffect(() => {
    stepRef.current = step;
  });
  useEffect(() => {
    // the page's scripts have taken it over: the keys and the boxes answer from here on (a browser test waits for this)
    wrap.current?.setAttribute("data-ready", "");
    const key = (e: KeyboardEvent) => {
      if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || e.altKey || e.ctrlKey || e.metaKey) return;
      const on = document.activeElement;
      if (on && on !== document.body && !wrap.current?.contains(on)) return;
      if (stepRef.current(e.key === "ArrowDown" ? 1 : -1, on)) e.preventDefault();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);

  const left = waiting.filter((q) => !rows[q.id].said || rows[q.id].mark === "judge").length;
  const todo = needs(items, rows);
  /** The first row that still needs a click, brought to the middle of the window (clear of the picture above and the bar below), the
   *  keyboard on its first button: on a phone a box in focus would raise the keyboard over it. */
  const jump = () => {
    if (!todo[0]) return;
    show(todo[0].id);
    const tr = wrap.current?.querySelector<HTMLElement>(`tr[data-q="${todo[0].id}"]`);
    tr?.scrollIntoView({ block: "center" });
    tr?.querySelector<HTMLElement>("button[data-accept]:not(:disabled), button[data-mark-btn]")?.focus({ preventScroll: true });
  };
  const changed = items.filter((q) => rows[q.id].note.startsWith("you changed")).length;
  const cur = items.find((q) => q.id === at);
  const about = cur ?? items[0];
  const outline = cur && cur.outlined && pageAt === pageOf(cur) ? cur.box : null;
  const whole = `/api/scan/${pageAt}`;
  const says = !cur || pageAt !== pageOf(cur)
    ? "The whole page: no answer is outlined."
    : outline
      ? `Brought to question ${cur.label}, the row in focus. It follows the row; nothing opens.`
      : cur.waits?.words === "not found on the photo"
        ? `The whole page: question ${cur.label} was not found on it.`
        : `The whole page: question ${cur.label} has no box of its own on it.`;
  return (
    <section className="grid gap-[var(--space-3)]" aria-label="Check this paper" data-block="PaperChecker">
      <p className="flex flex-wrap items-center gap-[var(--space-2)]" data-part="standing">
        <StatusChip state={left ? "waiting" : "done"} words={left ? `${left} ${left === 1 ? "answer waits" : "answers wait"} for you` : "nothing waits for you"} />
        <span>{items.length} {items.length === 1 ? "answer" : "answers"}</span>
        <span className="b-caption">{place ? `${place} · ` : ""}code marks every answer from its reading</span>
      </p>
      {locked ? (
        <Notice tone="terracotta" alert>
          A page of this paper may be another child&rsquo;s, so nothing is written on it yet. <Link href={locked}>Say whose page it is</Link>
        </Notice>
      ) : null}
      {done ? (
        <Notice tone="neem">
          <b>Signed off</b>{next ? ` · opening ${next.words}` : ""}
          <span className="block">{items.length} {items.length === 1 ? "answer" : "answers"} kept as shown: {tally(items, rows)}.{changed ? ` You changed ${changed} ${changed === 1 ? "reading" : "readings"}.` : ""}</span>
        </Notice>
      ) : null}
      <div className="grid gap-[var(--space-3)] lg:grid-cols-[minmax(0,2fr)_minmax(0,7fr)] lg:items-start">
        <aside className="sticky top-0 z-10 grid min-w-0 gap-[var(--space-1)] bg-[var(--panel)] lg:top-[var(--space-2)] lg:max-h-[calc(100vh-var(--space-3))] lg:overflow-y-auto" data-view="paper" aria-label="The page as photographed">
          <h3 className="b-label max-lg:hidden">The page as photographed</h3>
          {pages.length > 1 ? (
            <p className="flex flex-wrap items-center gap-2" role="group" aria-label="Pages of this paper">
              {pages.map((p, i) => (
                <button key={p} type="button" className="btn secondary" aria-pressed={p === pageAt} onClick={() => setPageAt(p)}>Page {i + 1}</button>
              ))}
            </p>
          ) : null}
          {lost && lostOn === pageAt ? (
            <Card as="figure" data-page-not-found={pageAt.split("/")[1]} className="b-card">
              <p>{lost}</p>
              <figcaption className="b-muted">Its answers wait for you. Scan the page again and send it to be read.</figcaption>
            </Card>
          ) : (
            <figure data-block="PageImage" className="b-pagefig">
              <Zoom key={whole} src={whole} alt="The child's page as uploaded" outline={outline} shape={shapes[pageAt]} onShape={(w, h, turn) => shaped(pageAt, w, h, turn)} />
              <figcaption className="b-caption max-lg:sr-only" aria-live="polite">{says}</figcaption>
            </figure>
          )}
        </aside>
        <div className="grid min-w-0 gap-[var(--space-2)] max-lg:pb-24" data-part="evaluate">
          <p className="font-semibold" data-take="">
            {waiting.length
              ? `${waiting.length} ${waiting.length === 1 ? "answer needs" : "answers need"} your eye · ${settled.length} read and marked by the system`
              : `The system read all ${items.length} answers`}
          </p>
          <p className="b-caption" data-how="">{"Is the system's reading what the child wrote? Press Reading correct, type over it, or press Blank. Code gives the result."}</p>
          {/* why the row in focus waits, said whole and in one place, so no row changes height as the focus moves (a row the reader only
              guessed at says it under itself, always: check-table.tsx) */}
          <p className="b-caption min-h-[2lh]" aria-live="polite" data-says-focus="">{cur?.waits && !cur.waits.doubt ? `Question ${cur.label}: ${cur.says}` : ""}</p>
          {/* the pointer moved onto a row, not a row that slid under a resting pointer: a move is the person's, a shift of the page is not */}
          <div ref={wrap} onMouseMove={pointed} onClick={pointed} onFocus={pointed}>
            <CheckTable
              items={items} rows={rows} at={at} focus={focus} off={off} shapes={shapes} onShape={shaped} isDirty={isDirty}
              // a reading being typed has no mark yet: the engine gives it one when it is saved
              onType={(q, value) => patch(q.id, { value, dirty: true, blank: false, mark: "judge", note: "" })}
              onSave={save}
              onMark={press}
              onUnlock={(q) => {
                patch(q.id, { unlocked: true });
                requestAnimationFrame(() => wrap.current?.querySelector<HTMLInputElement>(`tr[data-q="${q.id}"] input[data-reading]`)?.focus());
              }}
            />
          </div>
          {/* off the checking path (S22 C7), each a fold of its own under the table: what is rarely needed, one press away */}
          {unnamed?.length ? (
            <p className="b-caption" data-part="unnamed">
              {unnamed.length} wrong {unnamed.length === 1 ? "answer has" : "answers have"} no named mistake; no sign-off waits for {unnamed.length === 1 ? "it" : "them"}. Name the mistake of{" "}
              {unnamed.map((u, i) => (
                <span key={u.href}>{i ? ", " : ""}<Link href={u.href}>question {u.label}</Link></span>
              ))}
            </p>
          ) : null}
          {about ? (
            <p className="b-caption" data-part="more">
              <Link href={`${here}?answer=${about.id}&more=1#more-${about.id}`}>A right answer is wrong, or a page is another child&rsquo;s?</Link> Opens more about question {about.label}{cur ? ", the row in focus" : ""}.
            </p>
          ) : null}
          {signable && !done ? (
            // always in view (4 Dec 2026: it was below 18 rows): at the foot of the window on a laptop, above the tab bar on a phone. tone: a card inside a card has no ground of its own, and this one floats over rows
            <Card as="section" tone="quiet" className="b-selbar flex flex-wrap lg:!py-[var(--space-2)] items-center gap-[var(--space-2)] max-lg:flex-nowrap" aria-label="Sign off this paper" data-part="sign-off">
              {/* one line: what still waits (pressed, it goes there) and the button. What the button waits for, row by row, is said to a
                  screen reader, which has no table beside it to see */}
              <p className="min-w-0 flex-1">
                {place ? <span className="b-vh">{place.replace(" back", "")}. </span> : null}
                {todo.length ? (
                  <button type="button" className="font-semibold underline" onClick={jump} data-left="">{todo.length} {todo.length === 1 ? "row still needs" : "rows still need"} a click<span className="b-vh">: Reading correct or Blank</span></button>
                ) : (
                  <b data-left="">All checked</b>
                )}
                <span className={locked ? "b-caption block" : "b-vh"} id="sign-off-says">
                  {locked ? <>A page of this paper may be another child&rsquo;s: <Link href={locked}>say whose page it is</Link> first.</> : why || "Signing off keeps every row as shown."}
                </span>
                {refused ? <span role="alert" className="block text-[var(--state-late)]" data-sign-error="">{refused}</span> : null}
              </p>
              <details className="b-caption open:order-last open:basis-full max-lg:hidden" data-keys="">
                <summary className="cursor-pointer">Keys</summary>
                ↓ ↑ move between rows · Enter in a box keeps its reading and goes to the next row · B blank · to sign off, click the button, or press Enter or Space on it
              </details>
              <button type="button" className="btn shrink-0" data-ux="action" data-sign-off="" aria-describedby="sign-off-says" disabled={!!locked || !!why || signing} onClick={signOff}>
                <span>All correct: sign off{next ? <span className="max-lg:sr-only"> and open the next child</span> : null}</span>
              </button>
            </Card>
          ) : refused ? (
            <p role="alert" className="text-[var(--state-late)]" data-sign-error="">{refused}</p>
          ) : null}
          {side}
        </div>
      </div>
    </section>
  );
}

/** After the last paper back is signed off (S22 C6): the papers not back are marked away, and the assessment opens, finished without them. */
export function MarkAway({ assessment, qrs, done }: { assessment: string; qrs: string[]; done: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const go = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await markAway({ key: assessment, qrs });
      if (r.ok) return router.push(done);
      setError(r.error);
    } catch {
      setError("Not every paper was marked away. Try again.");
    }
    setBusy(false);
    router.refresh();
  };
  return (
    <span className="mt-[var(--space-1)] flex flex-wrap items-center gap-[var(--space-2)]">
      <button type="button" className="btn" data-ux="action" data-mark-away="" disabled={busy} onClick={go}>Mark {qrs.length} away and finish</button>
      {error ? <span role="alert" className="text-[var(--state-late)]">{error}</span> : null}
    </span>
  );
}
