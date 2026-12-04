"use client";
/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as RKeyboardEvent, type PointerEvent as RPointerEvent, type SyntheticEvent } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/cards";
import { DataTable } from "@/components/data-table";
import Link from "@/components/link";
import { Notice } from "@/components/parts";
import { StatusChip, type State } from "@/components/status-chip";
import { NO_PICTURE } from "@/lib/no-picture";
import type { Waits } from "@/lib/reading-words";
import type { Column } from "@/lib/ux-rules";
import { markAnswer, markAway, signOffAll, tellWritten, type Mark as Said } from "./mark-action";
import { Tag } from "./tag";

// Checking a paper on one page (S22 C1 to C7, ADR 0137 point 4): the page as photographed beside one table. The answers that wait for a person
// come first, in page order; the ones the system settled are folded under one line. A row shows the child's writing cut out of the photograph, the
// reading in a box a person may type over, and the mark the ENGINE gives that reading: nothing here works out right or wrong. The row in focus is
// outlined on the picture, which moves to it by itself. One button accepts every row as shown, signs the paper off and opens the next child's.
export type Mark = "right" | "wrong" | "working" | "blank" | "judge";
export type Q = {
  id: string;
  label: string;
  question: string;
  /** the engine's mark, or "judge" where it has given none yet */
  mark: Mark;
  /** why it waits for a person, in short words; null for an answer the system settled */
  waits: Waits | null;
  /** the same said whole, for whoever wants it (shown when the tag is pointed at) */
  says: string;
  /** read as blank: accepted as shown, it says the child wrote nothing */
  blank: boolean;
  /** not digits (a tick, a sentence): code cannot mark it, so the person says right or wrong */
  byHand: boolean;
  /** the engine holds a reading of it that a person may judge now */
  open: boolean;
  capture: string;
  page: number;
  box: number[] | null;
  /** the question's own region is known on its page (else the whole page is shown) */
  outlined: boolean;
  /** the right answer the engine holds */
  answer: string | null;
  /** the reading as it stands: a person's word, else the engine's reading, else its guess */
  read: string;
};
type Row = { value: string; mark: Mark; blank: boolean; said: boolean; dirty: boolean; byHand: boolean; busy: boolean; error: string; note: string };
/** A page's photograph as it loaded: its size, the quarter turns that stand it upright, and whether it is the sentence shown where there is no picture. */
type Shape = { w: number; h: number; turn: number; none: boolean };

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
const MIN = 1;
const MAX = 6;
// the picture brought to an answer: its box about two fifths of the frame's width and a fifth of its height, so the questions beside it show too
const FOLLOW = { wide: 2.5, tall: 5, most: 4 };
const IN_FOCUS = "!bg-[var(--highlight)] [&>td]:!bg-[var(--highlight)]";
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const pageOf = (q: Q) => `${q.capture}/${q.page}`;
const many = (qs: Q[]) => `Question${qs.length > 1 ? "s" : ""} ${qs.map((q) => q.label).join(", ")}`;

/** A picture to look at closely: zoom buttons, the wheel, a pinch, and a drag to move about it. A page photographed sideways is turned upright
 *  (a landscape photograph of a portrait page is a quarter turn out), and Rotate turns it by hand where that guess is wrong. The answer in focus
 *  (`outline`) is outlined, and the picture moves and zooms to it by itself each time it changes. */
function Zoom({ src, alt, outline, shape, onShape }: { src: string; alt: string; outline?: number[] | null; shape?: Shape; onShape: (w: number, h: number, turn?: number) => void }) {
  const [view, setView] = useState({ s: 1, x: 0, y: 0 });
  const [size, setSize] = useState<{ w: number; h: number } | null>(shape ? { w: shape.w, h: shape.h } : null);
  const [turn, setTurn] = useState<number | null>(shape?.turn ?? null);
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLSpanElement>(null);
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const last = useRef<{ d: number; x: number; y: number } | null>(null);
  const to = useCallback((s: number, ax: number, ay: number) => {
    // zoom about the point (ax, ay) of the frame, so what is under the finger stays under it
    setView((v) => {
      const n = clamp(s, MIN, MAX);
      if (n === MIN) return { s: MIN, x: 0, y: 0 };
      const k = n / v.s;
      return { s: n, x: ax - (ax - v.x) * k, y: ay - (ay - v.y) * k };
    });
  }, []);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setView((v) => {
        const n = clamp(v.s * (e.deltaY < 0 ? 1.2 : 1 / 1.2), MIN, MAX);
        if (n === MIN) return { s: MIN, x: 0, y: 0 };
        const k = n / v.s;
        const ax = e.clientX - r.left;
        const ay = e.clientY - r.top;
        return { s: n, x: ax - (ax - v.x) * k, y: ay - (ay - v.y) * k };
      });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  const deg = turn ?? 0;
  const at = outline?.length === 4 ? outline.join(",") : "";
  // the answer in focus comes into view by itself: measured where it lies on the page as drawn (turned or not), then the page is zoomed and
  // moved so that it sits in the middle of the frame, never past the page's own edge. With no answer outlined the whole page shows.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const f = box.current;
      const c = inner.current;
      const m = mark.current;
      if (!f || !c) return;
      if (!m) return setView({ s: 1, x: 0, y: 0 });
      const [fr, cr, mr] = [f.getBoundingClientRect(), c.getBoundingClientRect(), m.getBoundingClientRect()];
      const was = cr.width / c.offsetWidth || 1;
      const u = { x: (mr.left - cr.left) / was, y: (mr.top - cr.top) / was, w: mr.width / was, h: mr.height / was };
      const s = clamp(Math.min(fr.width / (u.w * FOLLOW.wide), fr.height / (u.h * FOLLOW.tall)), MIN, FOLLOW.most);
      const within = (want: number, room: number, whole: number) => Math.min(0, Math.max(room - whole * s, want));
      setView({ s, x: within(fr.width / 2 - (u.x + u.w / 2) * s, fr.width, c.offsetWidth), y: within(fr.height / 2 - (u.y + u.h / 2) * s, fr.height, c.offsetHeight) });
    });
    return () => cancelAnimationFrame(frame);
  }, [at, size, deg]);
  const down = (e: RPointerEvent) => {
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    last.current = null;
  };
  const move = (e: RPointerEvent) => {
    const p = pts.current.get(e.pointerId);
    if (!p) return;
    const was = { ...p };
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const r = box.current!.getBoundingClientRect();
    if (pts.current.size >= 2) {
      const [a, b] = [...pts.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (last.current && last.current.d > 0) to(view.s * (d / last.current.d), (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
      last.current = { d, x: 0, y: 0 };
    } else if (view.s > MIN) {
      setView((v) => ({ ...v, x: v.x + (e.clientX - was.x), y: v.y + (e.clientY - was.y) }));
    }
  };
  const up = (e: RPointerEvent) => {
    pts.current.delete(e.pointerId);
    last.current = null;
  };
  const [l, t, r, b] = outline?.length === 4 ? outline.map(Number) : [0, 0, 0, 0];
  const centre = () => {
    const r = box.current?.getBoundingClientRect();
    return { x: (r?.width ?? 0) / 2, y: (r?.height ?? 0) / 2 };
  };
  // the page as it stands after the turn: width over height, and the photograph inside it sized so that, turned, it fills it exactly
  const side = deg % 180 !== 0;
  const w = size?.w ?? 1;
  const h = size?.h ?? 1.414;
  const ratio = side ? h / w : w / h;
  return (
    <div className="b-zoomwrap">
      <div className="b-zoombar max-lg:hidden" role="group" aria-label="Zoom the picture">
        <button type="button" className="btn secondary" aria-label="Zoom out" onClick={() => to(view.s / 1.4, centre().x, centre().y)} data-zoom-out="">−</button>
        <button type="button" className="btn secondary" aria-label="Zoom in" onClick={() => to(view.s * 1.4, centre().x, centre().y)} data-zoom-in="">+</button>
        <button type="button" className="btn secondary" aria-label="Fit the picture" onClick={() => setView({ s: 1, x: 0, y: 0 })} data-zoom-fit="">Fit</button>
        <button
          type="button"
          className="btn secondary"
          aria-label="Turn the page a quarter"
          onClick={() => {
            const next = (deg + 90) % 360;
            setTurn(next);
            setView({ s: 1, x: 0, y: 0 });
            if (size) onShape(size.w, size.h, next);
          }}
          data-rotate=""
        >
          Rotate ↻
        </button>
        <a href={src} target="_blank" rel="noreferrer" className="btn secondary" data-page-open="">Open full size</a>
        <span className="b-muted" aria-live="polite">{Math.round(view.s * 100)}%</span>
      </div>
      {/* the frame is as tall as the page may stand: most of a laptop's window, a little over a third of a phone's, where it alone stays at the top
          (the buttons are a laptop's: a phone pinches and drags) */}
      <Card flush ref={box} className="b-zoom max-h-[var(--zoom-h)] [--zoom-h:38vh] lg:[--zoom-h:70vh]" data-zoom={view.s.toFixed(2)} data-turn={deg} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div ref={inner} className="b-zoomin" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}>
          <div className="relative mx-auto" style={{ aspectRatio: `${ratio}`, width: `min(100%, calc(var(--zoom-h) * ${ratio}))` }}>
            <div
              className="absolute left-1/2 top-1/2"
              style={{ width: `${(side ? w / h : 1) * 100}%`, height: `${(side ? h / w : 1) * 100}%`, transform: `translate(-50%, -50%) rotate(${deg}deg)` }}
            >
              <img
                src={src}
                alt={alt}
                draggable={false}
                className="h-full w-full"
                onLoad={(e) => {
                  const im = e.currentTarget;
                  setSize({ w: im.naturalWidth, h: im.naturalHeight });
                  // a page is taller than wide: a wider photograph was taken sideways, its top at the right
                  setTurn((x) => x ?? (im.naturalWidth > im.naturalHeight ? 270 : 0));
                  onShape(im.naturalWidth, im.naturalHeight);
                }}
              />
              {r > l && b > t ? <span ref={mark} data-testid="crop-outline" className="b-box" style={{ left: `${l * 100}%`, top: `${t * 100}%`, width: `${(r - l) * 100}%`, height: `${(b - t) * 100}%` }} /> : null}
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}

/** The child's writing for one answer, cut out of its page's own photograph by CSS: the same picture the page shows, drawn so large that the
 *  answer's box fills this frame, and turned as the page is turned. No second picture is asked of the engine. */
function Cut({ src, box, shape, label, onLoad }: { src: string; box: number[]; shape?: Shape; label: string; onLoad: (e: SyntheticEvent<HTMLImageElement>) => void }) {
  const [l, t, r, b] = box.map(Number);
  // the cut's own width over height as photographed (an A4 page until the photograph has loaded), then as it stands once turned
  const ratio = ((r - l) * (shape?.w ?? 1)) / ((b - t) * (shape?.h ?? 1.414));
  const deg = shape?.turn ?? 0;
  const side = deg % 180 !== 0;
  const out = side ? 1 / ratio : ratio;
  return (
    <span className="b-cut" role="img" aria-label={label} data-cut="" style={{ aspectRatio: `${out}`, width: `min(100%, calc(var(--tap) * ${out}))` }}>
      <span style={{ width: `${(side ? ratio : 1) * 100}%`, height: `${(side ? 1 / ratio : 1) * 100}%`, transform: `translate(-50%, -50%) rotate(${deg}deg)` }}>
        <img src={src} alt="" loading="lazy" draggable={false} onLoad={onLoad} style={{ width: `${100 / (r - l)}%`, transform: `translate(${-l * 100}%, ${-t * 100}%)` }} />
      </span>
    </span>
  );
}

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
  const router = useRouter();
  const [rows, setRows] = useState<Record<string, Row>>(() =>
    Object.fromEntries(items.map((q) => [q.id, { value: q.read, mark: q.mark, blank: q.blank, said: false, dirty: false, byHand: q.byHand, busy: false, error: "", note: "" }])),
  );
  // what the rows hold now, kept beside the state so that a save which runs after the press that asked for it reads the newest word
  const latest = useRef(rows);
  const change = (next: (rs: Record<string, Row>) => Record<string, Row>) => {
    latest.current = next(latest.current);
    setRows(latest.current);
  };
  // one save at a time, in the order asked: a reading typed is saved before the sign-off that follows it
  const queue = useRef<Promise<void>>(Promise.resolve());
  const enqueue = (run: () => Promise<void>) => {
    queue.current = queue.current.then(run).catch(() => undefined);
  };
  const patch = (id: string, p: Partial<Row>) => change((rs) => ({ ...rs, [id]: { ...rs[id], ...p } }));
  const waiting = items.filter((q) => q.waits);
  const settled = items.filter((q) => !q.waits);
  const first = items.find((q) => q.id === focus) ?? waiting[0];
  const [at, setAt] = useState<string | undefined>(first?.id);
  const [pageAt, setPageAt] = useState(first ? pageOf(first) : items[0] ? pageOf(items[0]) : "");
  const [shapes, setShapes] = useState<Record<string, Shape>>({});
  const [signing, setSigning] = useState(false);
  const [done, setDone] = useState(false);
  const [refused, setRefused] = useState("");
  const wrap = useRef<HTMLDivElement>(null);
  const pages = [...new Set(items.map(pageOf))];
  const off = !!locked || (done && !!next);

  const shaped = (page: string) => (w: number, h: number, turn?: number) =>
    setShapes((s) => (s[page] && turn === undefined ? s : { ...s, [page]: { w, h, turn: turn ?? (w > h ? 270 : 0), none: w === NO_PICTURE.w && h === NO_PICTURE.h } }));
  const show = (id: string) => {
    const q = items.find((x) => x.id === id);
    if (!q) return;
    setAt(id);
    setPageAt(pageOf(q));
  };

  /** What the child wrote, said by a person: saved in place, and the row shows the mark the engine gives it. */
  const save = (q: Q, wrote: string, blank = false) => {
    patch(q.id, { busy: true, dirty: false, error: "" });
    enqueue(async () => {
      try {
        const r = await tellWritten({ result: q.id, paper, wrote, blank });
        if (!r.ok) return patch(q.id, { busy: false, dirty: true, error: r.error });
        const now = blank ? "" : wrote;
        patch(q.id, {
          busy: false, said: true, value: now, mark: r.mark, blank: r.mark === "blank",
          byHand: latest.current[q.id].byHand || r.mark === "judge",
          note: now === q.read ? "" : `you changed ${q.read || "nothing"} to ${now || "blank"}`,
          error: r.mark === "judge" ? "Code cannot mark these words: say Right or Wrong." : "",
        });
      } catch {
        patch(q.id, { busy: false, dirty: true, error: "Nothing was saved. Try again." });
      }
    });
  };
  /** Right or wrong, said by a person, for an answer code cannot mark (a tick, a sentence). The engine judges only a reading it holds: where it
   *  holds none, the words in the box are saved first. */
  const judge = (q: Q, m: Said) => {
    patch(q.id, { busy: true, error: "" });
    enqueue(async () => {
      try {
        const row = latest.current[q.id];
        if (!(q.open || row.said) || row.dirty) {
          const wrote = row.value.trim();
          if (!wrote) return patch(q.id, { busy: false, error: "Type what the child wrote first, then say Right or Wrong." });
          const t = await tellWritten({ result: q.id, paper, wrote });
          if (!t.ok) return patch(q.id, { busy: false, error: t.error });
          if (t.mark !== "judge") return patch(q.id, { busy: false, dirty: false, said: true, mark: t.mark, blank: t.mark === "blank" });
        }
        const r = await markAnswer({ result: q.id, paper, mark: m });
        patch(q.id, r.ok ? { busy: false, dirty: false, said: true, mark: r.mark, blank: r.mark === "blank", error: "" } : { busy: false, error: r.error });
      } catch {
        patch(q.id, { busy: false, error: "Nothing was saved. Try again." });
      }
    });
  };

  // what "All correct" would send: every row that waits and no person has yet settled here, and any reading typed and not saved
  const unsent = (rs: Record<string, Row>) => items.filter((q) => (q.waits && !rs[q.id].said) || rs[q.id].dirty);
  const noWord = unsent(rows).filter((q) => !rows[q.id].value.trim() && !rows[q.id].blank);
  const noMark = waiting.filter((q) => rows[q.id].byHand && rows[q.id].mark === "judge" && !noWord.includes(q));
  const why = locked
    ? "A page of this paper may be another child's: say whose page it is first."
    : noWord.length
      ? `${many(noWord)} ${noWord.length > 1 ? "have" : "has"} no reading: type what the child wrote, or press Blank.`
      : noMark.length
        ? `${many(noMark)} ${noMark.length > 1 ? "need" : "needs"} Right or Wrong from you: code cannot mark ${noMark.length > 1 ? "them" : "it"}.`
        : "";
  const signOff = () => {
    setSigning(true);
    setRefused("");
    enqueue(async () => {
      const now = latest.current;
      const send = unsent(now).map((q) => ({ result: q.id, wrote: now[q.id].value.trim(), blank: !now[q.id].value.trim() }));
      try {
        const r = await signOffAll({ paper, rows: send });
        const sent = new Set(send.map((x) => x.result));
        change((rs) => Object.fromEntries(Object.entries(rs).map(([id, row]) => [id, r.marks[id] ? { ...row, mark: r.marks[id], blank: r.marks[id] === "blank", said: row.said || sent.has(id), dirty: false, busy: false } : row])));
        if (!r.ok) {
          setSigning(false);
          setRefused(r.error);
          if (r.at) show(r.at);
          // an answer the engine has since held for a person is a row that waits: the page reads the paper again
          router.refresh();
          return;
        }
        setDone(true);
        // the next paper takes this one's place; after the last one back, this page says how the assessment stands
        if (next) router.push(next.href);
        else router.refresh();
      } catch {
        setSigning(false);
        // the press may have reached the server and its answer been lost: pressed again, it writes nothing twice (`signOffAll`)
        setRefused("No answer came back. Press again: nothing is written twice.");
      }
    });
  };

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
    const here = held ? trs.indexOf(held) : -1;
    const cur = trs.findIndex((tr) => tr.dataset.q === at);
    // from the row that holds the keyboard; with the keyboard in no row yet it starts in the row in focus, where that row has a box to type in
    const to = here >= 0 ? trs[clamp(here + by, 0, trs.length - 1)] : box(trs[cur]) ? trs[cur] : trs[clamp(cur + by, 0, trs.length - 1)];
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
  const typed = (q: Q) => (e: RKeyboardEvent<HTMLInputElement>) => {
    const wrote = e.currentTarget.value.trim();
    if (e.key === "Enter") {
      e.preventDefault();
      // Enter says "this is what is written": a reading changed, or one no person has yet stood behind
      if (wrote && (latest.current[q.id].dirty || !latest.current[q.id].said)) save(q, wrote);
    } else if ((e.key === "b" || e.key === "B") && !rows[q.id].byHand && !e.altKey && !e.ctrlKey && !e.metaKey) {
      // B is blank where the answer is a number; in a sentence it is a letter
      e.preventDefault();
      save(q, "", true);
    }
  };

  const tally = (qs: Q[]) =>
    ([["right", "right"], ["wrong", "wrong"], ["blank", "blank"], ["judge", "no mark yet"]] as const)
      .map(([m, words]) => [qs.filter((q) => (rows[q.id].mark === "working" ? "wrong" : rows[q.id].mark) === m).length, words] as const)
      .filter(([n]) => n)
      .map(([n, words]) => `${n} ${words}`)
      .join(" · ");
  const left = waiting.filter((q) => !rows[q.id].said || rows[q.id].mark === "judge").length;
  const changed = items.filter((q) => rows[q.id].note).length;

  const cut = (q: Q) => {
    const shape = shapes[pageOf(q)];
    if (q.waits?.words === "not found on the photo") return <span className="b-muted">—<span className="b-vh"> No cut-out: question {q.label} was not found on the photo</span></span>;
    if (!q.outlined || !q.box || shape?.none) return <span className="b-caption">on the page</span>;
    return <Cut src={`/api/scan/${pageOf(q)}`} box={q.box} shape={shape} label={`What the child wrote for question ${q.label}, cut from the photograph`} onLoad={(e) => shaped(pageOf(q))(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} />;
  };
  const columns: Column<Q>[] = [
    { key: "q", label: "Q", num: true, width: "2.5rem", keep: true, value: (q) => q.label },
    {
      key: "answer", label: "Right answer", width: "5.5rem", keep: true, value: (q) => q.answer ?? q.question,
      cell: (q) => <><b>{q.answer ?? "yours to judge"}</b> <span className="b-caption">{q.question}</span></>,
    },
    { key: "cut", label: "Child wrote", width: "8.5rem", keep: true, value: () => null, cell: cut },
    {
      key: "read", label: "Reading", width: "9.5rem", keep: true, value: (q) => rows[q.id].value,
      cell: (q) => {
        const row = rows[q.id];
        return (
          <span className="flex items-center gap-1">
            <input
              className={`input ${row.byHand ? "!w-full" : "!w-16"}`}
              type="text"
              inputMode={row.byHand ? "text" : "numeric"}
              maxLength={40}
              aria-label={`What the child wrote for question ${q.label}`}
              aria-invalid={row.error ? true : undefined}
              aria-describedby={row.error || row.note ? `said-${q.id}` : undefined}
              value={row.value}
              disabled={off}
              data-reading=""
              // a reading being typed has no mark yet: the engine gives it one when it is saved
              onChange={(e) => patch(q.id, { value: e.target.value, dirty: true, blank: false, mark: "judge" })}
              onBlur={(e) => {
                const wrote = e.target.value.trim();
                if (latest.current[q.id].dirty && wrote) save(q, wrote);
              }}
              onKeyDown={typed(q)}
            />
            {q.waits && !row.blank ? (
              <button type="button" className="btn secondary shrink-0 whitespace-nowrap" disabled={off} onClick={() => save(q, "", true)} data-blank="">
                Blank<span className="b-vh"> for question {q.label}</span>
              </button>
            ) : null}
          </span>
        );
      },
    },
    {
      key: "mark", label: "Mark", status: true, width: "7rem", keep: true, value: (q) => rows[q.id].mark,
      cell: (q) => {
        const row = rows[q.id];
        return (
          <span className="grid justify-items-center gap-1" aria-live="polite" aria-busy={row.busy}>
            <StatusChip state={CHIP[row.mark].state} words={CHIP[row.mark].words} round />
            {row.byHand && row.mark === "judge" ? (
              <span className="flex flex-wrap justify-center gap-1" role="group" aria-label={`Mark question ${q.label}`}>
                {BUTTONS.map((b) => (
                  <button key={b.mark} type="button" className="btn secondary" disabled={off} onClick={() => judge(q, b.mark)} data-mark-btn={b.mark}>{b.words}</button>
                ))}
              </span>
            ) : null}
          </span>
        );
      },
    },
    {
      key: "why", label: "Why it waits", width: "8.5rem", keep: true, value: (q) => q.waits?.words,
      cell: (q) => {
        const row = rows[q.id];
        return (
          <span className="grid justify-items-start gap-1" id={`said-${q.id}`}>
            {q.waits ? <span title={q.says} data-why=""><Tag of={q.waits.tone}>{q.waits.words}</Tag></span> : null}
            {row.busy ? <span className="b-caption">saving…</span> : null}
            {row.note ? <span className="b-caption" data-note="">{row.note}</span> : null}
            {row.error ? <span role="alert" className="text-terracotta" data-mark-error="">{row.error}</span> : null}
          </span>
        );
      },
    },
  ];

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
          <span className="block">{items.length} {items.length === 1 ? "answer" : "answers"} kept as shown: {tally(items)}.{changed ? ` You changed ${changed} ${changed === 1 ? "reading" : "readings"}.` : ""}</span>
        </Notice>
      ) : null}
      <div className="grid gap-[var(--space-3)] lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start">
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
              <Zoom key={whole} src={whole} alt="The child's page as uploaded" outline={outline} shape={shapes[pageAt]} onShape={shaped(pageAt)} />
              <figcaption className="b-caption max-lg:sr-only" aria-live="polite">{says}</figcaption>
            </figure>
          )}
        </aside>
        <div className="grid min-w-0 gap-[var(--space-2)]" data-part="evaluate">
          <p className="font-semibold" data-take="">
            {waiting.length
              ? `${waiting.length} ${waiting.length === 1 ? "answer needs" : "answers need"} your eye · ${settled.length} read and marked by the system`
              : `The system read all ${items.length} answers`}
          </p>
          <div ref={wrap} onMouseOver={pointed} onClick={pointed} onFocus={pointed}>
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
                  ? [{ key: "settled", open: settled.some((q) => q.id === focus), rows: settled, head: <><b>{settled.length} read and marked by the system</b> <span className="b-muted">{tally(settled)}</span></> }]
                  : []),
              ]}
              extras={{ attrs: (q) => ({ "data-q": q.id, "data-mark": rows[q.id].mark, id: `a-${q.id}`, ...(q.id === at ? { "aria-current": "true", className: IN_FOCUS } : {}) }) }}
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
            <Card as="section" className="flex flex-wrap items-center gap-[var(--space-2)]" aria-label="Sign off this paper" data-part="sign-off">
              <div className="min-w-0 flex-1 basis-80">
                <p id="sign-off-says">{place ? <b>{place.replace(" back", "")}. </b> : null}{why || "Signing off keeps every row as shown."}</p>
                <p className="b-caption">Keys: ↓ next row · type to change a reading · B blank · Enter sign off</p>
                {refused ? <p role="alert" className="text-terracotta" data-sign-error="">{refused}</p> : null}
              </div>
              <button type="button" className="btn" data-ux="action" data-sign-off="" aria-describedby="sign-off-says" disabled={!!why || signing} onClick={signOff}>
                {next ? "All correct: sign off and open the next child" : "All correct: sign off"}
              </button>
            </Card>
          ) : null}
          {side}
        </div>
      </div>
    </section>
  );
}

/** After the last paper back is signed off (S22 C6): the papers not back are marked away, one by one through the assessment's own action, and
 *  the assessment opens, finished without them. */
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
      {error ? <span role="alert" className="text-terracotta">{error}</span> : null}
    </span>
  );
}
