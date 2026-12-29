"use client";

// Record a voice note in the browser (ADR 0257): press to start, press again to stop; the recording is handed over as a file. Uses the
// browser's MediaRecorder (webm in Chrome, mp4 in Safari). A browser without a microphone or permission says so instead.
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";

const MOST_MS = 3 * 60 * 1000;

export function VoiceButton({ onRecorded, busy }: { onRecorded: (f: File) => void; busy?: boolean }) {
  const rec = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [on, setOn] = useState(false);
  const [why, setWhy] = useState<string | null>(null);

  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    rec.current?.stop();
  };
  const start = async () => {
    setWhy(null);
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) return setWhy("This browser cannot record. Upload a voice note instead.");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return setWhy("The microphone was not allowed. Allow it in the browser, or upload a voice note.");
    }
    const r = new MediaRecorder(stream);
    const parts: Blob[] = [];
    r.ondataavailable = (e) => e.data.size && parts.push(e.data);
    r.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      setOn(false);
      const type = r.mimeType || "audio/webm";
      const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
      const blob = new Blob(parts, { type });
      if (blob.size) onRecorded(new File([blob], `notice.${ext}`, { type }));
    };
    rec.current = r;
    r.start();
    setOn(true);
    timer.current = setTimeout(stop, MOST_MS);
  };
  return (
    <>
      <Button type="button" variant={on ? undefined : "outline"} disabled={busy} onClick={on ? stop : start} aria-pressed={on} data-record="">
        {on ? "■ Stop and draft" : "● Record"}
      </Button>
      {why ? <span className="w-full text-[length:var(--text-label)] text-[var(--state-late)]">{why}</span> : null}
    </>
  );
}
