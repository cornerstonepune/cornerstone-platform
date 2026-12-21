"use client";

// Say it instead of typing it (ADR 0274): tap the microphone, speak, tap Stop, and the words land in the box beside it, to read and
// change before saving. The recording goes to the page's own `hear` action (speech to text, as a chat voice note's words, ADR 0261) and
// is not kept anywhere: only the words the person then saves. Two minutes at most, sent as pieces of under 30 seconds (lib/voice-pieces.ts,
// ADR 0275). Nothing is recorded before the tap, and the microphone is let go the moment it stops (or the page is left).
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/lib/icons";
import { piecesOf, wordsOf } from "@/lib/voice-pieces";

export type Heard = { ok: boolean; words: string; said?: string };

// Sarvam's speech to text takes at most 30 seconds of audio in one call, so the recording is cut into pieces before it goes (ADR 0275).
const MOST_SECS = 120;
const TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function SpeakWords({ hear, onWords, onSaid, label = "Say it instead of typing" }: { hear: (f: FormData) => Promise<Heard>; onWords: (w: string) => void; onSaid: (s: string | null) => void; label?: string }) {
  const [phase, setPhase] = useState<"idle" | "recording" | "hearing">("idle");
  const [secs, setSecs] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const cancelled = useRef(false);

  useEffect(
    () => () => {
      cancelled.current = true;
      if (rec.current && rec.current.state !== "inactive") rec.current.stop();
      stream.current?.getTracks().forEach((t) => t.stop());
    },
    [],
  );

  async function start() {
    onSaid(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return onSaid("This browser cannot record. Type it instead.");
    let mic: MediaStream;
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return onSaid("Allow the microphone to speak it.");
    }
    stream.current = mic;
    const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    const r = new MediaRecorder(mic, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 24000 });
    const chunks: Blob[] = [];
    const began = Date.now();
    cancelled.current = false;
    const tick = setInterval(() => {
      const s = Math.floor((Date.now() - began) / 1000);
      setSecs(s);
      if (s >= MOST_SECS && r.state !== "inactive") {
        onSaid("Stopped at two minutes. Tap again to add more.");
        r.stop();
      }
    }, 250);
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    r.onstop = () => {
      clearInterval(tick);
      mic.getTracks().forEach((t) => t.stop());
      stream.current = null;
      if (cancelled.current) return setPhase("idle");
      const mime = r.mimeType || type || "audio/webm";
      const blob = new Blob(chunks, { type: mime });
      if (blob.size < 800) {
        onSaid("Nothing was heard. Tap the microphone and speak a little longer.");
        return setPhase("idle");
      }
      setPhase("hearing");
      // speech to text hears 30 seconds a call: the recording goes as pieces cut at the quiet (lib/voice-pieces.ts, ADR 0275)
      void piecesOf(blob)
        .then((pieces) => wordsOf(pieces, hear))
        .then((got) => {
          if (got.words) onWords(got.words);
          else onSaid("No words were heard. Type them instead.");
        })
        .catch(() => onSaid("The words could not be heard. Type them instead."))
        .finally(() => setPhase("idle"));
    };
    rec.current = r;
    setSecs(0);
    setPhase("recording");
    r.start(1000);
  }

  if (phase === "recording")
    return (
      <span className="flex flex-wrap items-center gap-[var(--space-2)]" data-speaking>
        <span role="status" className="flex min-h-[var(--tap)] items-center gap-[var(--space-1)] text-[var(--ink)]">
          <span aria-hidden="true" className="size-[var(--space-2)] rounded-[var(--radius-pill)] bg-[var(--state-late)]" />
          Listening {clock(secs)}
        </span>
        <Button type="button" variant="outline" onClick={() => ((cancelled.current = true), rec.current?.stop())}>
          Cancel
        </Button>
        <Button type="button" onClick={() => rec.current?.state === "recording" && rec.current.stop()} data-speak-stop>
          <Icon name="stop" /> Stop
        </Button>
      </span>
    );
  return (
    <Button type="button" variant="outline" disabled={phase === "hearing"} onClick={() => void start()} data-speak-start>
      <Icon name="record" /> {phase === "hearing" ? "Turning it into words…" : label}
    </Button>
  );
}
