"use client";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "@/components/link";
import { ActionButton } from "@/components/ui/action";
import { Icon, type IconName } from "@/lib/icons";
import { sendRequest } from "./actions";

export type TellType = { code: string; label: string; who: string };
export type TellGroup = { label: string; types: TellType[] };
export type TellKid = { id: string; name: string };

/** A file the parent is sending: its kind for the school, and the bytes as they will go (a photo already made smaller). */
type Sent = { key: string; kind: "voice" | "photo" | "file"; name: string; file: File; url: string };

/** The site's upload cap (next.config bodySizeLimit 4 MB) less room for the words and the form's own fields. */
const MAX_BYTES = 3_500_000;
const MAX_FILES = 4;
const MAX_VOICE_SECONDS = 180;

/** Each group's drawing and the words under it on its tile (the four groups of ADR 0263; "Other" is "Something else"). */
const GROUP_LOOK: Record<string, { icon: IconName; name: string; tone: string }> = {
  "Day to day": { icon: "today", name: "Day to day", tone: "text-[var(--brand-olive)]" },
  "Fees and services": { icon: "money", name: "Fees and services", tone: "text-[var(--brand-clay)]" },
  "School life": { icon: "school-words", name: "School life", tone: "text-[var(--brand-monsoon)]" },
  Concerns: { icon: "ticket-concern", name: "A worry or complaint", tone: "text-[var(--state-late)]" },
  Other: { icon: "more", name: "Something else", tone: "text-[var(--ink-muted)]" },
};

const today = (plus = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + plus);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** A photo made at most 1600 px on its long side, as JPEG: a phone's 4 MB photo becomes about 300 KB. Anything the browser cannot draw
 *  (a HEIC photo on Chrome, a PDF) goes as it is. */
async function smaller(f: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(f.type) || f.size < 400_000) return f;
  try {
    const bmp = await createImageBitmap(f);
    const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * s);
    c.height = Math.round(bmp.height * s);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.8));
    return blob && blob.size < f.size ? new File([blob], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : f;
  } catch {
    return f;
  }
}

/** The kind of sound this browser records in: Chrome and Android WebM, Safari MP4 (the database takes these, ADR 0273). */
function voiceType(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus", "audio/ogg"]) if (MediaRecorder.isTypeSupported(t)) return t;
  return null;
}

const kb = (n: number) => (n < 1_000_000 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1_000_000).toFixed(1)} MB`);
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** A choice drawn as a chip: a real radio (the form's value, the label a tap target), lit when picked. */
function Chip({ name, value, checked, onPick, children, disabled }: { name: string; value: string; checked: boolean; onPick: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <label className={`inline-flex min-h-[var(--tap)] cursor-pointer items-center gap-[var(--space-1)] rounded-[var(--radius-pill)] border px-[var(--space-3)] text-[length:var(--text-secondary)] font-semibold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--focus)] ${checked ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--ground)]" : "border-[var(--line-control)] bg-[var(--ground)] text-[var(--ink)] hover:bg-[var(--surface)]"}`}>
      <input type="radio" name={name} value={value} checked={checked} onChange={onPick} disabled={disabled} className="sr-only" />
      {children}
    </label>
  );
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <legend className="mb-[var(--space-2)] flex items-center gap-[var(--space-2)] font-semibold">
      <span aria-hidden="true" className="inline-grid size-[var(--space-4)] place-items-center rounded-[var(--radius-pill)] bg-[var(--ink)] text-[length:var(--text-caption)] text-[var(--ground)]">
        {n}
      </span>
      {children}
    </legend>
  );
}

// SO-parent-request (ADR 0273). Tap 1, the group (four tiles and "Something else"); tap 2, the type in it (chips). Which child (chips; one child
// is picked already, "All my children" with more); From and To with Today and Tomorrow for an absence; the words, a voice note, photos and
// files. Send posts the whole form, files included, to `sendRequest`, which files it or comes back with `?refused=`.
export function TellForm({ groups, kids, startType, startGroup, viewer }: { groups: TellGroup[]; kids: TellKid[]; startType: string | null; startGroup: string | null; viewer: boolean }) {
  const startIn = groups.find((g) => g.types.some((t) => t.code === startType))?.label ?? (groups.some((g) => g.label === startGroup) ? startGroup : null);
  const [group, setGroup] = useState<string | null>(startIn);
  const [type, setType] = useState<string | null>(groups.some((g) => g.types.some((t) => t.code === startType)) ? startType : null);
  const [child, setChild] = useState<string>(kids.length === 1 ? kids[0].id : "");
  const fromBox = useRef<HTMLInputElement>(null);
  const toBox = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<Sent[]>([]);
  const [rec, setRec] = useState<{ r: MediaRecorder; started: number } | null>(null);
  const [secs, setSecs] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const picker = useRef<HTMLInputElement>(null);

  const shown = groups.find((g) => g.label === group);
  const chosen = groups.flatMap((g) => g.types).find((t) => t.code === type) ?? null;
  const absence = type === "absence";
  const bytes = files.reduce((a, f) => a + f.file.size, 0);
  const voice = files.find((f) => f.kind === "voice");

  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => {
      const s = Math.floor((Date.now() - rec.started) / 1000);
      setSecs(s);
      if (s >= MAX_VOICE_SECONDS) rec.r.stop();
    }, 250);
    return () => clearInterval(t);
  }, [rec]);
  useEffect(() => () => files.forEach((f) => URL.revokeObjectURL(f.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  function add(f: Sent): boolean {
    if (files.length >= MAX_FILES || bytes + f.file.size > MAX_BYTES) {
      setProblem(`Up to ${MAX_FILES} files and 3.5 MB in all.`);
      URL.revokeObjectURL(f.url);
      return false;
    }
    setFiles((xs) => [...xs, f]);
    setProblem(null);
    return true;
  }
  function remove(key: string) {
    setFiles((xs) => xs.filter((x) => (x.key === key ? (URL.revokeObjectURL(x.url), false) : true)));
  }

  async function record() {
    const kind = voiceType();
    if (!kind || !navigator.mediaDevices?.getUserMedia) {
      setProblem("This browser cannot record. Type your message, or add a voice note from your phone's recorder as a file.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream, { mimeType: kind });
      const parts: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && parts.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setRec(null);
        const mime = kind.split(";")[0];
        const blob = new Blob(parts, { type: mime });
        if (voice) remove(voice.key);
        const file = new File([blob], `voice-note.${mime === "audio/mp4" ? "m4a" : mime.split("/")[1]}`, { type: mime });
        add({ key: `v${Date.now()}`, kind: "voice", name: file.name, file, url: URL.createObjectURL(blob) });
      };
      r.start(1000);
      setSecs(0);
      setRec({ r, started: Date.now() });
      setProblem(null);
    } catch {
      setProblem("The microphone was not allowed. Allow it in the browser, or type your message.");
    }
  }

  async function pick(list: FileList | null) {
    for (const raw of Array.from(list ?? [])) {
      const isPhoto = raw.type.startsWith("image/");
      if (!isPhoto && raw.type !== "application/pdf" && !raw.type.startsWith("audio/")) {
        setProblem("Send a photo, a PDF or a voice recording.");
        continue;
      }
      const file = await smaller(raw);
      if (!add({ key: `f${Date.now()}${file.name}`, kind: raw.type.startsWith("audio/") ? "voice" : isPhoto ? "photo" : "file", name: file.name, file, url: URL.createObjectURL(file) })) break;
    }
    if (picker.current) picker.current.value = "";
  }

  function send(form: FormData) {
    for (const f of files) {
      form.append("file", f.file, f.name);
      form.append("file_kind", f.kind);
    }
    start(() => sendRequest(form));
  }

  return (
    <form data-block="Form" className="b-form" action={send}>
      <fieldset className="grid min-w-0 grid-cols-1 gap-[var(--space-2)]">
        <Step n={1}>What is it about?</Step>
        <div className="grid grid-cols-2 gap-[var(--space-2)]" role="group" aria-label="Groups">
          {groups.map((g) => {
            const look = GROUP_LOOK[g.label] ?? GROUP_LOOK.Other;
            const on = g.label === group;
            const one = g.types.length === 1 ? g.types[0] : null;
            return (
              <button
                key={g.label}
                type="button"
                aria-pressed={on}
                disabled={viewer}
                onClick={() => {
                  setGroup(g.label);
                  setType(one ? one.code : g.types.some((t) => t.code === type) ? type : null);
                }}
                className={`flex min-h-[var(--space-7)] min-w-0 items-center gap-[var(--space-2)] rounded-[var(--radius-control)] px-[var(--space-3)] py-[var(--space-2)] text-left ${on ? "border-2 border-[var(--ink)] bg-[var(--surface)]" : "border border-[var(--line-control)] bg-[var(--ground)] hover:bg-[var(--surface)]"} ${one ? "col-span-2" : ""}`}
              >
                <span className={`shrink-0 ${look.tone}`}>
                  <Icon name={look.icon} />
                </span>
                <span className="grid min-w-0 break-words">
                  <span className="text-[length:var(--text-secondary)] font-semibold leading-tight">{look.name}</span>
                  {one ? null : (
                    <span className="text-[length:var(--text-caption)] text-[var(--ink-muted)]">
                      {g.types
                        .slice(0, 3)
                        .map((t) => t.label.split(/[,/]/)[0].trim())
                        .join(", ")}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
        {shown && shown.types.length > 1 ? (
          <div className="mt-[var(--space-1)] flex flex-wrap gap-[var(--space-2)]" role="radiogroup" aria-label={GROUP_LOOK[shown.label]?.name ?? shown.label}>
            {shown.types.map((t) => (
              <Chip key={t.code} name="type" value={t.code} checked={type === t.code} onPick={() => setType(t.code)} disabled={viewer}>
                {t.label}
              </Chip>
            ))}
          </div>
        ) : null}
        {type && shown && shown.types.length === 1 ? <input type="hidden" name="type" value={type} /> : null}
      </fieldset>

      {kids.length > 0 ? (
        <fieldset className="grid min-w-0 grid-cols-1 gap-[var(--space-2)]">
          <Step n={2}>Which child?</Step>
          <div className="flex flex-wrap gap-[var(--space-2)]" role="radiogroup" aria-label="Which child?">
            {kids.map((k) => (
              <Chip key={k.id} name="child" value={k.id} checked={child === k.id} onPick={() => setChild(k.id)} disabled={viewer}>
                {k.name}
              </Chip>
            ))}
            {kids.length > 1 ? (
              <Chip name="child" value="all" checked={child === "all"} onPick={() => setChild("all")} disabled={viewer}>
                {kids.length === 2 ? "Both" : "All my children"}
              </Chip>
            ) : null}
          </div>
          {absence ? (
            <>
              <div className="grid grid-cols-2 gap-[var(--space-2)]">
                <div className="b-field">
                  <label htmlFor="f-from">From</label>
                  <input ref={fromBox} id="f-from" name="from" type="date" disabled={viewer} />
                </div>
                <div className="b-field">
                  <label htmlFor="f-to">To</label>
                  <input ref={toBox} id="f-to" name="to" type="date" disabled={viewer} />
                </div>
              </div>
              <div className="flex flex-wrap gap-[var(--space-2)]">
                {[
                  ["Today", today()],
                  ["Tomorrow", today(1)],
                ].map(([w, d]) => (
                  <button key={w} type="button" disabled={viewer} onClick={() => {
                      if (fromBox.current) fromBox.current.value = d;
                      if (toBox.current) toBox.current.value = d;
                    }} className="min-h-[var(--tap)] rounded-[var(--radius-pill)] border border-[var(--line-control)] px-[var(--space-3)] text-[length:var(--text-secondary)] font-semibold hover:bg-[var(--surface)]">
                    {w}
                  </button>
                ))}
              </div>
            </>
          ) : null}
        </fieldset>
      ) : null}

      <fieldset className="grid min-w-0 grid-cols-1 gap-[var(--space-2)]">
        <Step n={kids.length > 0 ? 3 : 2}>Tell us: type, or speak</Step>
        <div className="b-field">
          <label htmlFor="f-body" className="sr-only">
            What would you like to tell us?
          </label>
          <textarea id="f-body" name="body" maxLength={2000} rows={4} placeholder={absence ? "A reason, if you like" : "Write here, or record a voice note"} disabled={viewer} />
        </div>
        {files.length ? (
          <ul className="grid grid-cols-1 gap-[var(--space-1)]" aria-label="Sending with it">
            {files.map((f) => (
              <li key={f.key} className="flex items-center gap-[var(--space-2)] rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] px-[var(--space-2)] py-[var(--space-1)]">
                {f.kind === "voice" ? (
                  <audio controls src={f.url} preload="metadata" className="h-[var(--tap)] min-w-0 flex-1" aria-label="Your voice note" />
                ) : (
                  <span className="flex min-w-0 flex-1 items-center gap-[var(--space-2)]">
                    {f.kind === "photo" ? (
                      // eslint-disable-next-line @next/next/no-img-element -- a blob: preview of the parent's own photo
                      <img src={f.url} alt="" className="size-[var(--tap)] shrink-0 object-cover" />
                    ) : (
                      <Icon name="details" />
                    )}
                    <span className="min-w-0 truncate text-[length:var(--text-secondary)]">
                      <b>{f.name}</b> · {kb(f.file.size)}
                    </span>
                  </span>
                )}
                <button type="button" onClick={() => remove(f.key)} className="min-h-[var(--tap)] px-[var(--space-1)] text-[length:var(--text-secondary)] underline">
                  Remove
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="grid grid-cols-2 gap-[var(--space-2)]">
          {rec ? (
            <button type="button" onClick={() => rec.r.stop()} className="flex min-h-[var(--tap)] items-center justify-center gap-[var(--space-1)] rounded-[var(--radius-control)] border border-[var(--state-late)] bg-[var(--state-late-bg)] font-semibold text-[var(--state-late)]">
              <Icon name="stop" />
              Stop · {mmss(secs)}
            </button>
          ) : (
            <button type="button" onClick={record} disabled={viewer} className="flex min-h-[var(--tap)] items-center justify-center gap-[var(--space-1)] rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--ground)] font-semibold hover:bg-[var(--surface)]">
              <Icon name="record" />
              {voice ? "Record again" : "Voice note"}
            </button>
          )}
          <button type="button" onClick={() => picker.current?.click()} disabled={viewer || files.length >= MAX_FILES} className="flex min-h-[var(--tap)] items-center justify-center gap-[var(--space-1)] rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--ground)] font-semibold hover:bg-[var(--surface)]">
            <Icon name="photo" />
            {files.some((f) => f.kind !== "voice") ? "Add another" : "Photo or file"}
          </button>
          <input ref={picker} type="file" accept="image/*,application/pdf,audio/*" multiple hidden onChange={(e) => pick(e.target.files)} aria-label="Photo or file" />
        </div>
        {problem ? (
          <p role="alert" className="text-[length:var(--text-secondary)] text-[var(--state-late)]">
            {problem}
          </p>
        ) : null}
      </fieldset>

      <div className="flex flex-wrap items-center gap-[var(--space-3)]">
        <ActionButton kind="send" primary disabled={viewer || pending || !!rec} aria-busy={pending}>
          Send
        </ActionButton>
        <Link href="/parent" className="inline-flex min-h-[var(--tap)] items-center underline">
          Cancel
        </Link>
      </div>
      <p className="text-[length:var(--text-secondary)] text-[var(--ink-muted)]">
        {viewer
          ? "You are seeing this page as the parent, so it cannot be sent from here."
          : chosen
            ? `Goes to ${chosen.who}. The answer comes on WhatsApp and shows under Messages.`
            : "The answer comes on WhatsApp and shows under Messages."}
      </p>
    </form>
  );
}
