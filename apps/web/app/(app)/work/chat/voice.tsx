"use client";

// A voice note in the chat box (ADR 0261): tap the mic to start, tap again to stop. The phone's own recorder (MediaRecorder) at a low
// bitrate so about four minutes fit under the 4 MB a chat file may be; it stops by itself at four minutes. The recording is kept as an
// unsent chat file (the same path as a photo) and goes with the next Send. Nothing is recorded before the person taps, and the microphone
// is released the moment it stops.
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/lib/icons";
import { attachFile, hearPiece, hearVoice, keepWords } from "./actions";
import { piecesOf, wordsOf } from "@/lib/voice-pieces";
import { clock } from "./files";

/** A sent voice note's words. Speech to text hears 30 seconds a call, so the browser cuts the recording at the quiet into pieces
 * (lib/voice-pieces.ts, ADR 0277) and keeps the words. Without the recording at hand, the engine hears it whole. */
export async function wordsOfVoice(message: string, blob?: Blob) {
  if (!blob) return void hearVoice(message);
  try {
    const got = await wordsOf(await piecesOf(blob), hearPiece);
    if (got.words) await keepWords(message, got.words);
  } catch {
    // quiet, as before: the note was sent
  }
}

/** The longest a voice note is: four minutes. The database allows five; a note this long is ~720 KB at the bitrate below. */
export const VOICE_MOST_SECS = 240;
const BITS_PER_SECOND = 24000;
const MOST_BYTES = 4 * 1024 * 1024 - 64 * 1024;
const EXT: [RegExp, string][] = [
  [/webm/, ".webm"],
  [/mp4|aac/, ".m4a"],
  [/ogg/, ".ogg"],
];
const TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

export type Voice = { id: string; name: string; size: number; secs: number; blob?: Blob };

export function VoiceButton({ thread, disabled, onReady, onSaid, onRecording }: { thread: string; disabled: boolean; onReady: (v: Voice) => void; onSaid: (s: string | null) => void; onRecording: (on: boolean) => void }) {
  const [phase, setPhase] = useState<"idle" | "recording" | "saving">("idle");
  const [secs, setSecs] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const cancelled = useRef(false);
  const stream = useRef<MediaStream | null>(null);

  // leaving the page lets the microphone go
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
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return onSaid("This browser cannot record. Type your message instead.");
    let mic: MediaStream;
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return onSaid("Allow the microphone to record a voice note.");
    }
    stream.current = mic;
    const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    const r = new MediaRecorder(mic, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: BITS_PER_SECOND });
    const chunks: Blob[] = [];
    const began = Date.now();
    cancelled.current = false;
    const tick = setInterval(() => {
      const s = Math.floor((Date.now() - began) / 1000);
      setSecs(s);
      if (s >= VOICE_MOST_SECS && r.state !== "inactive") {
        onSaid("The recording stopped at 4 minutes, the longest a voice note can be.");
        r.stop();
      }
    }, 250);
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    r.onstop = () => {
      clearInterval(tick);
      mic.getTracks().forEach((t) => t.stop());
      stream.current = null;
      onRecording(false);
      if (cancelled.current) return setPhase("idle");
      const length = Math.max(1, Math.min(VOICE_MOST_SECS, Math.round((Date.now() - began) / 1000)));
      const mime = r.mimeType || type || "audio/webm";
      const blob = new Blob(chunks, { type: mime });
      if (blob.size < 800) {
        onSaid("Nothing was recorded. Tap the microphone and speak a little longer.");
        return setPhase("idle");
      }
      if (blob.size > MOST_BYTES) {
        onSaid("That voice note is too big to send. Keep it under 4 minutes.");
        return setPhase("idle");
      }
      setPhase("saving");
      const form = new FormData();
      form.set("file", new File([blob], `voice${EXT.find(([re]) => re.test(mime))?.[1] ?? ".webm"}`, { type: mime }));
      form.set("secs", String(length));
      void attachFile(thread, form)
        .catch(() => ({ ok: false, said: "That voice note could not be attached.", file: undefined }))
        .then((got) => {
          if (got.ok && got.file) onReady({ id: got.file, name: "Voice note", size: blob.size, secs: length, blob });
          else onSaid(got.said);
          setPhase("idle");
        });
    };
    rec.current = r;
    setSecs(0);
    setPhase("recording");
    onRecording(true);
    r.start(1000);
  }

  const stop = () => rec.current?.state === "recording" && rec.current.stop();
  const cancel = () => {
    cancelled.current = true;
    stop();
  };

  if (phase === "recording")
    return (
      <>
        <span role="status" data-recording aria-label={`Recording ${clock(secs)}`} className="flex min-h-[var(--tap)] min-w-0 flex-1 items-center gap-[var(--space-2)] text-[var(--ink)]">
          <span aria-hidden="true" className="size-[var(--space-2)] rounded-[var(--radius-pill)] bg-[var(--state-late)]" />
          Recording {clock(secs)}
        </span>
        <Button type="button" variant="outline" onClick={cancel} data-voice-cancel>
          Cancel
        </Button>
        <Button type="button" aria-label="Stop and keep the voice note" onClick={stop} data-voice-stop>
          <Icon name="stop" /> Stop
        </Button>
      </>
    );
  return (
    <Button type="button" variant="outline" size="icon" aria-label="Record a voice note" disabled={disabled || phase === "saving"} onClick={() => void start()} data-voice-start>
      <Icon name="record" />
    </Button>
  );
}
