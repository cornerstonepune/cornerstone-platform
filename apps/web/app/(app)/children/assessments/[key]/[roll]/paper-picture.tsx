"use client";
/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode, type SyntheticEvent } from "react";
import { Card } from "@/components/cards";

// The page as photographed, beside the Check table (S22 C1): the picture that moves by itself to the answer in focus, and the child's
// writing for one answer cut out of that same picture.

/** A page's photograph as it loaded: its size, the quarter turns that stand it upright, and whether it is the sentence shown where there is no picture. */
export type Shape = { w: number; h: number; turn: number; none: boolean };
const MIN = 1;
const MAX = 6;
// the picture brought to an answer: its box about two fifths of the frame's width and a fifth of its height, so the questions beside it show too
const FOLLOW = { wide: 2.5, tall: 5, most: 4 };
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** A picture to look at closely: zoom buttons, the wheel, a pinch, and a drag to move about it. A page photographed sideways is turned upright
 *  (a landscape photograph of a portrait page is a quarter turn out), and Rotate turns it by hand where that guess is wrong. The answer in focus
 *  (`outline`) is outlined, and the picture moves and zooms to it by itself each time it changes. */
export function Zoom({ src, alt, outline, shape, onShape, lead }: { src: string; alt: string; outline?: number[] | null; shape?: Shape; onShape: (w: number, h: number, turn?: number) => void; lead?: ReactNode }) {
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
      <div className="b-zoombar" role="toolbar" aria-label="The picture" data-part="photo-tools">
        {lead}
        <span className="b-zoomgrp max-lg:hidden" role="group" aria-label="Zoom the picture">
          <button type="button" className="b-tool" aria-label="Zoom out" onClick={() => to(view.s / 1.4, centre().x, centre().y)} data-zoom-out="">−</button>
          <output aria-live="polite">{Math.round(view.s * 100)}%</output>
          <button type="button" className="b-tool" aria-label="Zoom in" onClick={() => to(view.s * 1.4, centre().x, centre().y)} data-zoom-in="">+</button>
          <button type="button" className="b-tool" aria-label="Fit the picture" onClick={() => setView({ s: 1, x: 0, y: 0 })} data-zoom-fit="">Fit</button>
        </span>
        <button
          type="button"
          className="b-tool"
          aria-label="Turn the page a quarter"
          onClick={() => {
            const next = (deg + 90) % 360;
            setTurn(next);
            setView({ s: 1, x: 0, y: 0 });
            if (size) onShape(size.w, size.h, next);
          }}
          data-rotate=""
        >
          ↻
        </button>
        <a href={src} target="_blank" rel="noreferrer" className="b-tool" aria-label="Open full size" data-page-open="">⤢</a>
      </div>
      {/* the frame is as tall as the page may stand: most of a laptop's window, a little over a third of a phone's, where it alone stays at the top
          (the zoom buttons are a laptop's: a phone pinches and drags; ↻ and ⤢ show on a phone too) */}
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
export function Cut({ src, box, shape, label, onLoad }: { src: string; box: number[]; shape?: Shape; label: string; onLoad: (e: SyntheticEvent<HTMLImageElement>) => void }) {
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
