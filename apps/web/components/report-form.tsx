"use client";

import { useActionState, useState, useSyncExternalStore, type ClipboardEvent } from "react";
import { Card } from "@/components/cards";
import { ActionButton } from "@/components/ui/action";
import { submitNote, type Said } from "@/lib/feedback-actions";
import { ASKS, isAsk, WARNING, type AskKind } from "@/lib/feedback-words";
import { Icon, type IconName } from "@/lib/icons";

// The form of "Report a problem or suggest something": a bug, a change or a feature request (ADR 0289; the boxes ask for what that kind needs), what happened, what the person expected, a screenshot, where (the page the person
// came from, editable) and Send. A client component only so the words stay in the boxes when a note is refused; React empties a form once
// its action has run, so each answer opens the form afresh (`key`) holding what came back. The page's own form knows the length limit; the
// top bar's dialog (ADR 0187) does not ask the database for it, so the server's own check (`submitNote`) says when a note is too long. The
// note's words are never kept with a child's name: the warning says so. The screenshot (ADR 0242) is chosen, pasted or captured, shrunk
// here to a JPEG and sent with the form; it is kept in the database and never goes to GitHub.

const DRAWN: Record<AskKind, IconName> = { bug: "fix-this", change: "correct", feature: "idea" };
const WIDEST = 1600;

/** A picture shrunk to at most WIDEST pixels across, as a JPEG: a phone's screenshot or a whole screen fits well under the 3 MB limit. */
async function shrink(src: CanvasImageSource, w: number, h: number): Promise<Blob | null> {
  const k = Math.min(1, WIDEST / w);
  const c = document.createElement("canvas");
  c.width = Math.round(w * k);
  c.height = Math.round(h * k);
  c.getContext("2d")?.drawImage(src, 0, 0, c.width, c.height);
  return new Promise((done) => c.toBlob(done, "image/jpeg", 0.82));
}

async function fromFile(f: File): Promise<Blob | null> {
  if (!f.type.startsWith("image/")) return null;
  const img = await createImageBitmap(f).catch(() => null);
  return img ? shrink(img, img.width, img.height) : null;
}

/** This tab, as the browser shares it: the browser asks first. The report window is hidden while the picture is taken. */
async function captureTab(): Promise<Blob | null> {
  const box = document.querySelector<HTMLElement>("dialog[open]");
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, preferCurrentTab: true } as DisplayMediaStreamOptions);
  try {
    if (box) box.style.visibility = "hidden";
    const v = document.createElement("video");
    v.srcObject = stream;
    v.muted = true;
    await v.play();
    await new Promise((r) => setTimeout(r, 400));
    return await shrink(v, v.videoWidth, v.videoHeight);
  } finally {
    stream.getTracks().forEach((t) => t.stop());
    if (box) box.style.visibility = "";
  }
}

const noChange = () => () => {};

export function ReportForm({ from, maxChars }: { from: string; maxChars?: number }) {
  const [shot, setShot] = useState<{ blob: Blob; url: string } | null>(null);
  const [said, action, pending] = useActionState<Said, FormData>(async (before, fd) => {
    const answer = await submitNote(before, fd);
    if (answer?.ok) setShot(null); // a report that was sent took its screenshot with it; a refused one keeps it, as the boxes keep their words
    return answer;
  }, null);
  const [shotSaid, setShotSaid] = useState("");
  const kept = said?.kept ?? {};
  const [picked, setPicked] = useState<{ kind: AskKind; after: Said } | null>(null);
  const kind = picked?.after === said ? picked.kind : kept.kind && isAsk(kept.kind) ? kept.kind : null;
  const asks = kind ? ASKS[kind] : { what: "What happened, or what you would like", expected: "What did you expect?" };
  // a phone's browser cannot capture a tab: the button shows only where it can (known after the page has loaded, so server and browser agree)
  const canCapture = useSyncExternalStore(noChange, () => !!navigator.mediaDevices?.getDisplayMedia, () => false);

  const take = (blob: Blob | null) => {
    if (shot) URL.revokeObjectURL(shot.url);
    setShot(blob ? { blob, url: URL.createObjectURL(blob) } : null);
    setShotSaid(blob ? "" : "That is not a picture. Please choose a screenshot.");
  };
  const onPaste = (e: ClipboardEvent) => {
    const f = [...e.clipboardData.files].find((x) => x.type.startsWith("image/"));
    if (!f) return;
    e.preventDefault();
    void fromFile(f).then(take);
  };
  const send = (fd: FormData) => {
    fd.delete("pick");
    if (shot) fd.set("shot", shot.blob, "screenshot.jpg");
    action(fd);
  };

  return (
    <form action={send} onPaste={onPaste} key={JSON.stringify(said)} data-block="Form" className="b-form">
      {said ? (
        <Card as="p" tone="quiet" compact role="status" className={`block text-[length:var(--text-label)] ${said.ok ? "bg-neem/10" : "bg-terracotta/10"}`}>
          {said.words}
        </Card>
      ) : null}
      <fieldset className="b-field">
        <legend>What is it?</legend>
        <div className="flex flex-wrap gap-[var(--space-2)]">
          {(Object.keys(ASKS) as AskKind[]).map((k) => (
            <label key={k} className="b-chip-radio">
              <input type="radio" name="kind" value={k} required defaultChecked={kept.kind === k} onChange={() => setPicked({ kind: k, after: said })} />
              <Icon name={DRAWN[k]} size={18} />
              {ASKS[k].name}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="b-field">
        <label htmlFor="f-what">{asks.what}</label>
        <textarea id="f-what" name="what" maxLength={maxChars} required defaultValue={kept.what} aria-describedby="report-warning" className="min-h-28 py-2" />
      </div>
      <div className="b-field">
        <label htmlFor="f-expected">{asks.expected}</label>
        <textarea id="f-expected" name="expected" maxLength={maxChars} defaultValue={kept.expected} className="min-h-16 py-2" />
      </div>
      <p id="report-warning" className="b-muted">
        {WARNING}
      </p>
      <div className="b-field">
        <label htmlFor="f-shot">Screenshot (optional)</label>
        <div className="flex flex-wrap items-center gap-[var(--space-2)]">
          <input id="f-shot" name="pick" type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && void fromFile(e.target.files[0]).then(take)} />
          {canCapture ? (
            <button type="button" className="btn secondary" onClick={() => void captureTab().then(take, () => setShotSaid("The browser did not share the page. You can choose or paste a screenshot instead."))}>
              <Icon name="photo" size={20} />
              Capture this page
            </button>
          ) : null}
        </div>
        <p className="b-muted">Choose one, paste one here, or capture this page. Only the school&rsquo;s owners see it; it never leaves the console.</p>
        {shotSaid ? <p className="b-muted" role="alert">{shotSaid}</p> : null}
        {shot ? (
          <figure data-shot className="grid justify-items-start gap-[var(--space-1)]">
            {/* eslint-disable-next-line @next/next/no-img-element -- a picture made in this browser, never fetched */}
            <img src={shot.url} alt="The screenshot that will be sent" className="max-h-48 w-auto rounded-[var(--radius-control)] border border-[var(--line)]" />
            <button type="button" className="btn tertiary" onClick={() => take(null)}>
              Remove screenshot
            </button>
          </figure>
        ) : null}
      </div>
      <div className="b-field">
        <label htmlFor="f-where">Where (the page you came from)</label>
        <input id="f-where" name="where" defaultValue={kept.where ?? from} />
      </div>
      <div>
        <ActionButton kind="send" primary disabled={pending} data-press data-main>
          {pending ? "Sending…" : "Send"}
        </ActionButton>
      </div>
    </form>
  );
}
