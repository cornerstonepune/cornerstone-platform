"use client";

// Draft it for me (ADR 0257): speak, upload a voice note or type what a notice is about; the engine hears the recording and the model
// writes a title and words into the form (`onDraft`). Nothing is written or sent: the person reads the draft and changes what they like.
import { useState, useTransition } from "react";
import { Notice } from "@/components/parts";
import { Button, buttonVariants } from "@/components/ui/button";
import { Icon } from "@/lib/icons";
import { draftWithAI } from "./actions";
import { VoiceButton } from "./voice-button";

export function AiDraft({ onDraft }: { onDraft: (d: { title: string; words: string }) => void }) {
  const [ask, setAsk] = useState("");
  const [audio, setAudio] = useState<File | null>(null);
  const [said, setSaid] = useState<{ ok: boolean; said: string } | null>(null);
  const [busy, start] = useTransition();
  const go = (rec: File | null) =>
    start(async () => {
      const f = new FormData();
      f.set("ask", ask);
      if (rec) f.set("audio", rec);
      const r = await draftWithAI(f);
      if (r.ok) {
        onDraft(r);
        setSaid({ ok: true, said: r.heard ? `Drafted from what you said: “${r.heard.slice(0, 160)}${r.heard.length > 160 ? "…" : ""}”. Read it and change what you like.` : "Drafted. Read it and change what you like." });
      } else setSaid({ ok: false, said: r.said });
    });
  return (
    <section aria-label="Draft it for me" className="grid gap-[var(--space-2)] rounded-[var(--radius-control)] bg-[var(--kind-note-bg)] p-[var(--space-3)]" data-ai-draft="">
      <div className="flex flex-wrap items-center gap-[var(--space-2)]">
        <span className="min-w-0 grow basis-64">
          <strong className="inline-flex items-center gap-[var(--space-1)]">
            <Icon name="from-draft" size={18} />
            Draft it for me
          </strong>
          <span className="block text-[length:var(--text-label)] text-[var(--ink-muted)]">Speak or type, in any language</span>
        </span>
        <VoiceButton
          busy={busy}
          onRecorded={(f) => {
            setAudio(f);
            go(f);
          }}
        />
        <label className={`${buttonVariants({ variant: "outline" })} cursor-pointer`}>
          <Icon name="upload" size={16} />
          Upload a voice note
          <input
            type="file"
            accept="audio/*,.m4a,.mp3,.wav,.ogg,.opus,.webm,.aac"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setAudio(f);
              if (f) go(f);
            }}
          />
        </label>
      </div>
      <div className="flex flex-wrap items-end gap-[var(--space-2)]">
        <div className="b-field min-w-0 grow basis-64">
          <label htmlFor="notice-ask">Or type what it is about</label>
          <input id="notice-ask" value={ask} maxLength={2000} onChange={(e) => setAsk(e.target.value)} placeholder="Annual day 10 Jan, Gurukul, 4:30 to 7, uniform, two seats a family" />
        </div>
        <Button type="button" disabled={busy || (!ask.trim() && !audio)} onClick={() => go(audio)}>
          {busy ? "Writing…" : "Draft it"}
        </Button>
      </div>
      {said ? (
        <Notice tone={said.ok ? "neem" : "terracotta"} alert={!said.ok}>
          {said.said}
        </Notice>
      ) : null}
    </section>
  );
}

