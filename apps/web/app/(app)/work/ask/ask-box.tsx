"use client";

// The Ask box (ADR 0264): type a question or press the microphone; the answer comes with the pages it came from and a thumbs up or down.
// Phone first: one column, every control 44 px. A spoken question is sent as the recording; what the engine heard is shown above the answer.
import { useRef, useState, useTransition } from "react";
import Link from "@/components/link";
import { Icon } from "@/lib/icons";
import { Button } from "@/components/ui/button";
import { askByVoice, askQuestion, rateAnswer, type Asked } from "./actions";

const MOST_MS = 45 * 1000;
const EXAMPLES = ["What do I teach tomorrow?", "How do I teach this lesson?", "What is pending on me?"];

export function Answer({ a, thumbs = true }: { a: Extract<Asked, { ok: true }>; thumbs?: boolean }) {
  const [mark, setMark] = useState<boolean | null>(null);
  const [busy, go] = useTransition();
  const rate = (v: boolean) => go(async () => {
    const next = mark === v ? null : v;
    const r = await rateAnswer(a.id, next);
    if (r.ok) setMark(next);
  });
  return (
    <div className="grid gap-[var(--space-2)]" data-ask-answer={a.id}>
      {a.heard ? <p className="b-caption" data-ask-heard>I heard: {a.heard}</p> : null}
      <p className="whitespace-pre-line" data-ask-text>{a.answer}</p>
      {a.links.length ? (
        <ul className="flex flex-wrap gap-[var(--space-2)]" aria-label="Where this came from" data-ask-sources>
          {a.links.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className="b-btn b-btn-sm">{l.label}</Link>
            </li>
          ))}
        </ul>
      ) : null}
      {thumbs ? (
        <div className="flex items-center gap-[var(--space-2)]">
          <span className="b-caption">Was this helpful?</span>
          <Button type="button" variant="outline" disabled={busy} aria-pressed={mark === true} aria-label="Helpful" data-ask-up onClick={() => rate(true)}>👍</Button>
          <Button type="button" variant="outline" disabled={busy} aria-pressed={mark === false} aria-label="Not helpful" data-ask-down onClick={() => rate(false)}>👎</Button>
        </div>
      ) : null}
    </div>
  );
}

/** `quiet`: on a page with its own main action, Ask is an outline, and the example in the box stands for the three under it. */
export function AskBox({ quiet }: { quiet?: boolean }) {
  const [text, setText] = useState("");
  const [got, setGot] = useState<Asked | null>(null);
  const [busy, go] = useTransition();
  const [on, setOn] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const send = (q: string) => go(async () => {
    setGot(null);
    setGot(await askQuestion(q));
  });
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    rec.current?.stop();
  };
  const start = async () => {
    setWhy(null);
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) return setWhy("This browser cannot record. Type your question.");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return setWhy("The microphone was not allowed. Allow it in the browser, or type your question.");
    }
    const r = new MediaRecorder(stream);
    const parts: Blob[] = [];
    r.ondataavailable = (e) => e.data.size && parts.push(e.data);
    r.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      setOn(false);
      const type = r.mimeType || "audio/webm";
      const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
      if (!parts.length) return;
      const f = new FormData();
      f.set("audio", new File([new Blob(parts, { type })], `question.${ext}`, { type }));
      go(async () => {
        setGot(null);
        setGot(await askByVoice(f));
      });
    };
    rec.current = r;
    r.start();
    setOn(true);
    timer.current = setTimeout(stop, MOST_MS);
  };

  return (
    <section aria-label="Ask" className="grid gap-[var(--space-2)]" data-ask-box>
      <form
        className="flex flex-wrap items-end gap-[var(--space-2)]"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) send(text.trim());
        }}
      >
        <label htmlFor="ask-q" className="grid min-w-0 flex-[1_1_16rem] gap-[var(--space-0)] text-[length:var(--text-label)]">
          <span className="sr-only">Ask about your day, a lesson, a child, your tasks or an event</span>
          <input id="ask-q" name="question" className="input" autoComplete="off" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder="What do I teach tomorrow?" />
        </label>
        <Button type="submit" variant={quiet ? "outline" : undefined} disabled={busy || on || !text.trim()} data-ask-send>Ask</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={on ? stop : start} aria-pressed={on} aria-label={on ? "Stop and ask" : "Ask by voice"} data-ask-mic>
          <Icon name="record" size={18} />
          {on ? "Stop and ask" : "Voice"}
        </Button>
      </form>
      {why ? <p role="status" className="b-caption">{why}</p> : null}
      {busy ? <p role="status" className="b-caption">Looking…</p> : null}
      {!quiet && !got && !busy ? (
        <p className="m-0 flex flex-wrap gap-[var(--space-1)]">
          {EXAMPLES.map((x) => (
            <button key={x} type="button" className="chip" onClick={() => { setText(x); send(x); }}>{x}</button>
          ))}
        </p>
      ) : null}
      {got && got.ok ? <Answer a={got} /> : null}
      {got && !got.ok ? <p role="status" className="b-caption" data-ask-said>{got.said}</p> : null}
    </section>
  );
}
