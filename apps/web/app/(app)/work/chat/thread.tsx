"use client";

// One open chat (ADR 0260): its lines newest last (system lines drawn apart), "Make it a task" on any line, and the send box with @ names.
// Everything it shows comes from the page; a send is one door (chat_send), once however often Send is pressed (the message's key is
// made when its writing starts and kept until it is sent).
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { Card } from "@/components/cards";
import { Dialog } from "@/components/dialog";
import Link from "@/components/link";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/action";
import { Menu } from "@/components/ui/menu";
import { attachFile, makeTask, sendMessage } from "./actions";
import { ChatFiles, sizeWords, type ChatFile } from "./files";

export type Line = { id: string; mine: boolean; author: string; system: boolean; body: string; when: string; task: string | null; withdrawn: boolean; files: ChatFile[] };
type Person = { id: string; name: string };

const FIELD = "min-h-[var(--tap)] rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] px-[var(--space-2)] text-[var(--ink)]";
const LABEL = "grid gap-[var(--space-1)] text-[length:var(--text-label)] text-[var(--ink-muted)]";
const fresh = () => (typeof globalThis.crypto?.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

// A picture wider than this is scaled down in the browser before it is sent. This database is on a small plan with a tight disk budget and
// every file is kept in it (4 MB at most): a phone photo is 3 to 6 MB at 4000 px, a 1600 px one is a few hundred KB and reads the same on a screen.
const WIDEST = 1600;
const MOST = 4 * 1024 * 1024 - 64 * 1024;
const SCALED = new Set(["image/jpeg", "image/png", "image/webp"]);
const ACCEPT = "image/*,application/pdf,.pdf,.doc,.docx,.xls,.xlsx,.pptx,.txt,.csv,.heic,.heif";

async function shrunk(file: File): Promise<File> {
  if (!SCALED.has(file.type)) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, WIDEST / Math.max(bitmap.width, bitmap.height));
    if (scale === 1) {
      bitmap.close();
      return file;
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const type = file.type === "image/png" ? "image/png" : "image/jpeg";
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.85));
    if (!blob || blob.size >= file.size) return file;
    const stem = file.name.replace(/\.[^.]+$/, "");
    return new File([blob], `${stem}.${type === "image/png" ? "png" : "jpg"}`, { type });
  } catch {
    return file; // a picture this browser cannot read is sent as it is
  }
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A line's words, line breaks kept, each @Name of the thread's people marked. */
function Words({ text, names }: { text: string; names: string[] }): ReactNode {
  if (!names.length) return text;
  const re = new RegExp(`(@(?:${[...names].sort((a, b) => b.length - a.length).map(escape).join("|")}))`, "g");
  return text.split(re).map((part, i) =>
    i % 2 ? (
      <strong key={i} className="text-[var(--action-soft-ink)]">
        {part}
      </strong>
    ) : (
      part
    ),
  );
}

export function Thread({ thread, lines, people, staff, mayPost, label }: { thread: string; lines: Line[]; people: Person[]; staff: Person[]; mayPost: boolean; label: string }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Map<string, string>>(new Map()); // staff id -> the name as typed after @
  const [caret, setCaret] = useState(0);
  const key = useRef(fresh());
  const [busy, go] = useTransition();
  const [said, setSaid] = useState<string | null>(null);
  const [attached, setAttached] = useState<{ id: string; name: string; size: number }[]>([]);
  const [uploading, setUploading] = useState(0);
  const pick = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLLIElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const [target, setTarget] = useState<Line | null>(null);
  const [made, setMade] = useState<string | null>(null);
  const [making, makeGo] = useTransition();

  // the newest line in view when the chat opens and whenever a line is added
  const newest = lines.at(-1)?.id;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [newest, thread]);

  const names = useMemo(() => people.map((p) => p.name), [people]);
  const typing = /(?:^|\s)@([^@\n]{0,30})$/.exec(text.slice(0, caret));
  const offered = typing ? people.filter((p) => p.name.toLowerCase().includes(typing[1].toLowerCase())).slice(0, 6) : [];

  const choose = (p: Person) => {
    if (!typing) return;
    const at = caret - typing[1].length - 1;
    const next = `${text.slice(0, at)}@${p.name} ${text.slice(caret)}`;
    setText(next);
    setPicked(new Map(picked).set(p.id, p.name));
    const pos = at + p.name.length + 2;
    setCaret(pos);
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(pos, pos);
    });
  };

  const attach = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (pick.current) pick.current.value = "";
    if (!files.length) return;
    setSaid(null);
    setUploading((n) => n + files.length);
    for (const original of files) {
      const file = await shrunk(original);
      if (file.size > MOST) {
        setSaid(`${original.name} is over 4 MB. Choose a smaller one.`);
      } else {
        const form = new FormData();
        form.set("file", file);
        const r = await attachFile(thread, form).catch(() => ({ ok: false, said: "That file could not be attached.", file: undefined }));
        if (r.ok && r.file) setAttached((a) => [...a, { id: r.file as string, name: file.name, size: file.size }]);
        else setSaid(r.said);
      }
      setUploading((n) => n - 1);
    }
  };

  const send = () => {
    if (busy || uploading || (!text.trim() && !attached.length)) return;
    const mentions = [...picked].filter(([, name]) => text.includes(`@${name}`)).map(([id]) => id);
    setSaid(null);
    go(async () => {
      const r = await sendMessage(thread, text, mentions, key.current, attached.map((a) => a.id));
      if (!r.ok) return setSaid(r.said);
      setText("");
      setPicked(new Map());
      setAttached([]);
      key.current = fresh();
      router.refresh();
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-[var(--space-2)]">
      <ol aria-label={label} data-chat-lines className="m-0 flex min-h-0 flex-1 list-none flex-col gap-[var(--space-2)] overflow-y-auto p-0 pr-[var(--space-1)]">
        {lines.length === 0 ? <li className="text-[var(--ink-muted)]">No messages yet. Say hello.</li> : null}
        {lines.map((m) =>
          m.system ? (
            <li key={m.id} data-kind="system" className="text-center text-[length:var(--text-caption)] text-[var(--ink-muted)]">
              {m.body}
              {m.task ? (
                <>
                  {" "}
                  <Link href={`/work/tasks/${m.task}`} data-task-link>Open the task</Link>
                </>
              ) : null}
              <span> · {m.when}</span>
            </li>
          ) : (
            <Card as="li" key={m.id} compact tone={m.mine ? undefined : "quiet"} data-kind="text" data-mine={m.mine ? "" : undefined} className={`flex max-w-9/10 flex-col gap-[var(--space-0)] ${m.mine ? "self-end" : "self-start"}`}>
              <p className="m-0 flex items-center gap-[var(--space-2)] text-[length:var(--text-caption)] text-[var(--ink-muted)]">
                <span>{m.mine ? "You" : m.author}</span>
                <span>{m.when}</span>
                {!m.withdrawn ? (
                  <span className="ml-auto">
                    <Menu label={`More for the message from ${m.author} at ${m.when}`}>
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={(e) => {
                          (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open");
                          setMade(null);
                          setTarget(m);
                        }}
                      >
                        Make it a task
                      </Button>
                    </Menu>
                  </span>
                ) : null}
              </p>
              <p data-said className="m-0 whitespace-pre-line break-words text-[var(--ink)]">
                {m.withdrawn ? <em>Withdrawn</em> : <Words text={m.body} names={names} />}
              </p>
              {!m.withdrawn ? <ChatFiles files={m.files} /> : null}
            </Card>
          ),
        )}
        <li ref={end} aria-hidden="true" />
      </ol>

      {mayPost ? (
        <form
          aria-label="Send a message"
          className="relative grid gap-[var(--space-1)]"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          {offered.length ? (
            <ul aria-label="Mention someone" className="absolute right-0 bottom-full left-0 m-0 mb-[var(--space-1)] grid list-none gap-[var(--space-0)] rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--panel)] p-[var(--space-1)] shadow-[var(--shadow-pop)]">
              {offered.map((p) => (
                <li key={p.id}>
                  <button type="button" data-mention={p.id} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(p)} className="min-h-[var(--tap)] w-full rounded-[var(--radius-control)] px-[var(--space-2)] text-left hover:bg-[var(--surface)]">
                    {p.name}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {attached.length || uploading ? (
            <ul aria-label="Files to send" data-attached className="m-0 flex list-none flex-wrap gap-[var(--space-1)] p-0">
              {attached.map((a) => (
                <li key={a.id} className="flex min-h-[var(--tap)] items-center gap-[var(--space-1)] rounded-[var(--radius-pill)] bg-[var(--surface)] px-[var(--space-2)] text-[length:var(--text-secondary)]">
                  <span className="min-w-0 break-all">{a.name}</span>
                  <span className="whitespace-nowrap text-[var(--ink-muted)]">{sizeWords(a.size)}</span>
                  <button type="button" aria-label={`Do not send ${a.name}`} onClick={() => setAttached((x) => x.filter((y) => y.id !== a.id))} className="min-h-[var(--tap)] min-w-[var(--tap)]">
                    ×
                  </button>
                </li>
              ))}
              {uploading ? (
                <li role="status" className="flex min-h-[var(--tap)] items-center text-[var(--ink-muted)]">
                  Attaching {uploading === 1 ? "a file" : `${uploading} files`}…
                </li>
              ) : null}
            </ul>
          ) : null}
          <div className="flex items-end gap-[var(--space-2)]">
            <input ref={pick} type="file" multiple accept={ACCEPT} aria-label="Files to attach" data-attach className="sr-only" tabIndex={-1} onChange={(e) => void attach(e.target.files)} />
            <Button type="button" variant="outline" aria-label="Attach a photo or file" disabled={busy} onClick={() => pick.current?.click()}>
              Attach
            </Button>
            <textarea
              ref={box}
              name="body"
              aria-label="Message"
              rows={1}
              maxLength={4000}
              value={text}
              placeholder="Write a message. @ brings in a name."
              enterKeyHint="send"
              onChange={(e) => (setText(e.target.value), setCaret(e.target.selectionStart))}
              onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
              onKeyDown={(e) => {
                // a keyboard sends on Enter (Shift+Enter is a new line); a phone's Enter is a new line and Send is the button
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
                  e.preventDefault();
                  send();
                }
              }}
              className={`${FIELD} max-h-40 min-w-0 flex-1 resize-none py-[var(--space-2)]`}
            />
            <ActionButton kind="send" primary disabled={busy || uploading > 0 || (!text.trim() && !attached.length)} data-send>
              Send
            </ActionButton>
          </div>
          {said ? (
            <p role="alert" className="m-0 text-[var(--state-late)]">
              {said}
            </p>
          ) : null}
        </form>
      ) : (
        <p className="m-0 text-[var(--ink-muted)]">Only leaders post in this chat.</p>
      )}

      <Dialog open={!!target} onClose={() => setTarget(null)} title="Make it a task">
        {target ? (
          <form
            aria-label="Make it a task"
            className="grid gap-[var(--space-3)]"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              makeGo(async () => {
                const r = await makeTask(target.id, String(f.get("title") ?? ""), String(f.get("owner") ?? ""), String(f.get("due") ?? ""));
                if (!r.ok) return setMade(r.said);
                setTarget(null);
                router.refresh();
              });
            }}
          >
            <label className={LABEL}>
              What needs doing
              <input name="title" required maxLength={200} defaultValue={target.body.replace(/@/g, "").replace(/\s+/g, " ").trim().slice(0, 200)} className={FIELD} />
            </label>
            <div className="grid gap-[var(--space-3)] sm:grid-cols-2">
              <label className={LABEL}>
                Who does it
                <select name="owner" defaultValue="" className={FIELD}>
                  <option value="">Nobody yet</option>
                  {staff.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className={LABEL}>
                Due (optional)
                <input name="due" type="date" className={FIELD} />
              </label>
            </div>
            {made ? (
              <p role="alert" className="m-0 text-[var(--state-late)]">
                {made}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-[var(--space-2)]">
              <ActionButton kind="make" primary disabled={making}>
                {making ? "Making…" : "Make the task"}
              </ActionButton>
              <Button type="button" variant="outline" onClick={() => setTarget(null)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : null}
      </Dialog>
    </div>
  );
}
