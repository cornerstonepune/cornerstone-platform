"use client";

// A new 1:1, on the phone (ADR 0277, drawing /mnt/project-files/one-to-one/mock-390x3.png): first what was agreed last time, ticked as it is
// talked through; then the talk's words, recorded on the phone, from an uploaded recording, or pasted; then the AI's summary and actions, which
// the coordinator changes and signs. Speech to text hears 30 seconds a call, so the sound goes in pieces cut at the quiet
// (lib/voice-pieces.ts) and only the words come back: no recording is kept anywhere. The words are kept on the phone until signed, so a
// closed tab loses nothing.
import { DAY_MONTH, dashed } from "@/lib/week";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ActionButton } from "@/components/ui/action";
import { Button } from "@/components/ui/button";
import { Icon } from "@/lib/icons";
import { LiveWords, piecesOf, wordsOf } from "@/lib/voice-pieces";
import { draftTalk, hearTalk, signTalk, tickAction } from "../actions";
import type { Open } from "../data";

type Act = { title: string; who: "them" | "me"; due_on: string | null };
const FIELD = "w-full rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] p-[var(--space-2)] text-[length:var(--text-body)] text-[var(--ink)]";
const LABEL = "text-[length:var(--text-label)] font-semibold uppercase tracking-wide text-[var(--ink-muted)]";
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const SHORT = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).replace(DAY_MONTH, dashed);

function LastTime({ open, today }: { open: Open[]; today: string }) {
  const [done, setDone] = useState<Set<string>>(new Set());
  const [said, setSaid] = useState<string | null>(null);
  const [, go] = useTransition();
  if (!open.length) return null;
  const flip = (id: string) =>
    go(async () => {
      const on = !done.has(id);
      const r = await tickAction(id, on);
      if (!r.ok) return setSaid(r.said);
      setDone((d) => {
        const n = new Set(d);
        if (on) n.add(id);
        else n.delete(id);
        return n;
      });
    });
  return (
    <section aria-label="From last time" className="grid gap-[var(--space-1)]" data-last-time>
      <h2 className={LABEL}>From last time · {open.length}</h2>
      <p className="m-0 text-[var(--ink-muted)]">Talk them through and tick what is done.</p>
      <ul className="m-0 grid list-none p-0">
        {open.map((a) => {
          const on = done.has(a.task_id);
          const late = !on && !!a.due_on && a.due_on < today;
          return (
            <li key={a.task_id} className="border-b border-[var(--line)] py-[var(--space-2)]">
              <label className="flex min-h-[var(--tap)] cursor-pointer items-start gap-[var(--space-2)]">
                <input type="checkbox" checked={on} onChange={() => flip(a.task_id)} className="mt-[var(--space-1)] size-[var(--space-3)]" data-tick={a.task_id} />
                <span className="grid">
                  <span className={`font-semibold ${on ? "text-[var(--ink-muted)] line-through" : ""}`}>{a.title}</span>
                  <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">
                    {a.owner ?? "Nobody"} · {a.due_on ? `due ${SHORT(a.due_on)}` : "no date"} · from {SHORT(a.held_on)}
                    {late ? <strong className="ml-[var(--space-1)] text-[var(--state-late)]">late</strong> : null}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {said ? <p role="alert" className="m-0 text-[var(--state-late)]">{said}</p> : null}
    </section>
  );
}

export function NewTalk({ withStaff, withName, heldName, open, today }: { withStaff: string; withName: string; heldName: string; open: Open[]; today: string }) {
  const router = useRouter();
  const first = withName.split(" ")[0] || withName;
  const store = `one-to-one-words-${withStaff}`;
  const [words, setWords] = useState("");
  const [phase, setPhase] = useState<"idle" | "recording" | "hearing">("idle");
  const [secs, setSecs] = useState(0);
  const [heard, setHeard] = useState({ done: 0, of: 0, missed: 0 });
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [draft, setDraft] = useState<{ summary: string; actions: Act[]; unclear: string[] } | null>(null);
  const [busy, go] = useTransition();
  const live = useRef<LiveWords | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const upload = useRef<HTMLInputElement>(null);

  // the words are kept on this phone until the 1:1 is signed
  useEffect(() => {
    const kept = localStorage.getItem(store);
    if (kept) queueMicrotask(() => setWords((w) => w || kept));
  }, [store]);
  useEffect(() => {
    if (words) localStorage.setItem(store, words);
  }, [store, words]);
  useEffect(() => () => live.current?.cancel(), []);
  useEffect(() => {
    if (phase !== "recording") return;
    const began = Date.now();
    const t = setInterval(() => setSecs(Math.floor((Date.now() - began) / 1000)), 500);
    return () => clearInterval(t);
  }, [phase]);

  const add = (w: string) => w && setWords((old) => (old.trim() ? `${old.trim()} ${w}` : w));

  const record = async () => {
    setSaid(null);
    setHeard({ done: 0, of: 0, missed: 0 });
    const lw = new LiveWords((piece) => {
      setHeard((h) => ({ ...h, of: h.of + 1 }));
      // each piece is heard in turn, so the words land in the order they were said
      queue.current = queue.current.then(async () => {
        const r = await hearTalk(formOf(piece)).catch(() => ({ ok: false, words: "" }));
        add(r.words.trim());
        setHeard((h) => ({ ...h, done: h.done + 1, missed: h.missed + (r.words.trim() ? 0 : 1) }));
      });
    });
    try {
      await lw.start();
    } catch (e) {
      return setSaid({ ok: false, text: e instanceof Error ? e.message : "The microphone could not be used." });
    }
    live.current = lw;
    setSecs(0);
    setPhase("recording");
  };

  const stop = () => {
    live.current?.stop();
    live.current = null;
    setPhase("hearing");
    void queue.current.then(() => {
      setPhase("idle");
      setSaid({ ok: true, text: "The words are in the box. Read them, then write the summary." });
    });
  };

  const fromFile = async (file: File) => {
    setSaid(null);
    setPhase("hearing");
    try {
      const pieces = await piecesOf(file);
      setHeard({ done: 0, of: pieces.length, missed: 0 });
      const got = await wordsOf(pieces, hearTalk, (done, of) => setHeard((h) => ({ ...h, done, of })));
      add(got.words);
      setHeard((h) => ({ ...h, missed: got.missed }));
      setSaid(got.words ? { ok: true, text: "The words are in the box. Read them, then write the summary." } : { ok: false, text: "No words were heard in that recording." });
    } catch {
      setSaid({ ok: false, text: "That file could not be played here. Choose an audio recording (m4a, mp3, wav, ogg or webm)." });
    }
    setPhase("idle");
  };

  const write = () =>
    go(async () => {
      setSaid(null);
      const r = await draftTalk(withName, heldName, words, today);
      if (r.ok) setDraft({ summary: r.summary, actions: r.actions, unclear: r.unclear });
      else {
        setDraft((d) => d ?? { summary: "", actions: [], unclear: [] });
        setSaid({ ok: false, text: r.said });
      }
    });

  const sign = () =>
    go(async () => {
      if (!draft) return;
      const r = await signTalk(withStaff, words, draft.summary, draft.actions);
      if (!r.ok) return setSaid({ ok: false, text: r.said });
      localStorage.removeItem(store);
      router.push(`/staff/one-to-one/${r.id}`);
    });

  const setAct = (i: number, a: Partial<Act>) => setDraft((d) => (d ? { ...d, actions: d.actions.map((x, j) => (j === i ? { ...x, ...a } : x)) } : d));

  return (
    <div className="grid max-w-xl gap-[var(--space-4)]" data-new-talk>
      <LastTime open={open} today={today} />

      <section aria-label="Today's talk" className="grid gap-[var(--space-2)]">
        <h2 className={LABEL}>Today&apos;s talk</h2>
        {phase === "recording" ? (
          <div className="flex flex-wrap items-center gap-[var(--space-2)]" data-recording>
            <span role="status" className="flex min-h-[var(--tap)] items-center gap-[var(--space-1)] font-semibold">
              <span aria-hidden="true" className="size-[var(--space-2)] rounded-[var(--radius-pill)] bg-[var(--state-late)]" />
              Recording {clock(secs)}
            </span>
            <Button type="button" onClick={stop} data-talk-stop>
              <Icon name="stop" /> Stop
            </Button>
            <p className="m-0 w-full text-[length:var(--text-label)] text-[var(--ink-muted)]">Keep this page open and the phone awake. The words appear below as you talk.</p>
          </div>
        ) : (
          <div className="grid gap-[var(--space-1)] sm:grid-cols-2">
            <Button type="button" onClick={() => void record()} disabled={phase === "hearing" || busy} className="min-h-[calc(var(--tap)*1.4)]" data-talk-record>
              <Icon name="record" /> Record the talk
            </Button>
            <Button type="button" variant="outline" onClick={() => upload.current?.click()} disabled={phase === "hearing" || busy} className="min-h-[calc(var(--tap)*1.4)]" data-talk-upload>
              <Icon name="upload" /> Upload a recording
            </Button>
            <input ref={upload} type="file" accept="audio/*,.m4a,.mp3,.wav,.ogg,.webm,.aac" className="hidden" onChange={(e) => e.target.files?.[0] && void fromFile(e.target.files[0])} data-talk-file />
          </div>
        )}
        {phase === "hearing" || (heard.of > 0 && heard.done < heard.of) ? (
          <p role="status" className="m-0 text-[var(--ink-muted)]" data-talk-hearing>
            Turning it into words… {heard.done} of {heard.of} pieces
          </p>
        ) : null}
        {heard.missed > 0 && phase === "idle" ? <p className="m-0 text-[length:var(--text-label)] text-[var(--state-wait)]">{heard.missed} of {heard.of} pieces had no words (silence, or too noisy).</p> : null}
        <label className="grid gap-[var(--space-1)]">
          <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">The words of the talk: they fill in as it is heard, or paste or type them</span>
          <textarea value={words} onChange={(e) => setWords(e.target.value.slice(0, 100_000))} rows={8} className={FIELD} data-talk-words />
        </label>
        <p className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">The sound is never kept: it is turned into words and dropped. Only the words, the summary and the actions are kept, for {first}, you and the founders.</p>
        {!draft ? (
          <ActionButton kind="make" primary type="button" onClick={write} disabled={busy || phase !== "idle" || !words.trim()} data-talk-write>
            {busy ? "Writing…" : "Write the summary and actions"}
          </ActionButton>
        ) : null}
      </section>

      {draft ? (
        <section aria-label="Summary and actions" className="grid gap-[var(--space-2)]" data-talk-draft>
          {said ? <Said said={said} /> : null}
          <h2 className={LABEL}>Summary</h2>
          <textarea value={draft.summary} onChange={(e) => setDraft({ ...draft, summary: e.target.value.slice(0, 3000) })} rows={5} className={FIELD} placeholder="What is going well, what is hard, what was agreed." data-talk-summary />
          {draft.unclear.length ? (
            <ul className="m-0 grid list-disc gap-[var(--space-0)] pl-[var(--space-4)] text-[length:var(--text-label)] text-[var(--state-wait)]" data-talk-unclear>
              {draft.unclear.map((u) => <li key={u}>Check: {u}</li>)}
            </ul>
          ) : null}
          <h2 className={LABEL}>Actions · {draft.actions.length}</h2>
          <p className="m-0 text-[var(--ink-muted)]">Each goes on that person&apos;s My jobs, and the next 1:1 with {first} opens with the ones still open.</p>
          <ul className="m-0 grid list-none gap-[var(--space-2)] p-0">
            {draft.actions.map((a, i) => (
              <li key={i} className="grid gap-[var(--space-1)] border-b border-[var(--line)] pb-[var(--space-2)]" data-talk-action>
                <input value={a.title} onChange={(e) => setAct(i, { title: e.target.value.slice(0, 200) })} aria-label="What" className={FIELD} placeholder="What needs doing" />
                <div className="flex flex-wrap items-center gap-[var(--space-1)]">
                  <select value={a.who} onChange={(e) => setAct(i, { who: e.target.value as Act["who"] })} aria-label="Who does it" className={`${FIELD} w-auto`}>
                    <option value="them">{first}</option>
                    <option value="me">You</option>
                  </select>
                  <input type="date" value={a.due_on ?? ""} min={today} onChange={(e) => setAct(i, { due_on: e.target.value || null })} aria-label="By" className={`${FIELD} w-auto`} />
                  <Button type="button" variant="outline" aria-label={`Take out: ${a.title || "this action"}`} onClick={() => setDraft({ ...draft, actions: draft.actions.filter((_, j) => j !== i) })}>
                    <Icon name="clear" /> Take out
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <Button type="button" variant="outline" onClick={() => setDraft({ ...draft, actions: [...draft.actions, { title: "", who: "them", due_on: null }] })} data-talk-add>
            <Icon name="more" /> Add an action
          </Button>
          <ActionButton kind="sign" primary type="button" onClick={sign} disabled={busy || !draft.summary.trim()} data-talk-sign>
            {busy ? "Signing…" : "Sign and send to My jobs"}
          </ActionButton>
          <p className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">Once signed it is kept as it is. A correction is said at the next 1:1.</p>
        </section>
      ) : null}

      {said && !draft ? <Said said={said} /> : null}
    </div>
  );
}

/** What the last step said, beside the part it is about (a "write it yourself" lands above the empty draft, not under the phone's menu). */
function Said({ said }: { said: { ok: boolean; text: string } }) {
  return (
    <p role={said.ok ? "status" : "alert"} className={`m-0 ${said.ok ? "text-[var(--state-ok)]" : "text-[var(--state-late)]"}`} data-talk-said>
      {said.text}
    </p>
  );
}

function formOf(piece: Blob): FormData {
  const f = new FormData();
  f.set("file", new File([piece], "piece.wav", { type: "audio/wav" }));
  return f;
}
