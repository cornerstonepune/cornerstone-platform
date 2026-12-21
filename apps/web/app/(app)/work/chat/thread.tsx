"use client";

// One open chat (ADR 0260): its lines newest last (system lines drawn apart), "Make it a task" on any line, and the send box with @ names.
// Everything it shows comes from the page; a send is one door (chat_send), once however often Send is pressed (the message's key is
// made when its writing starts and kept until it is sent).
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Card } from "@/components/cards";
import Link from "@/components/link";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/action";
import { Menu } from "@/components/ui/menu";
import { attachFile, deleteMessage, editMessage, makeTask, seenBy, sendMessage, hearVoice, hearPiece, keepWords, type Seen } from "./actions";
import { piecesOf, wordsOf } from "@/lib/voice-pieces";
import { ACCEPT, DeleteDialog, FIELD, Items, MOST, SeenDialog, TaskDialog, Words, fresh, shrunk, type Line, type Person } from "./thread-parts";
import { ChatFiles, clock, sizeWords } from "./files";
import { VoiceButton } from "./voice";

export type { Line };
/** A press held this long (a finger on a phone) opens the message's menu. */
const HOLD_MS = 500;

async function wordsOfVoice(message: string, blob?: Blob) {
  if (!blob) return void hearVoice(message);
  try {
    const got = await wordsOf(await piecesOf(blob), hearPiece);
    if (got.words) await keepWords(message, got.words);
  } catch {
    // quiet, as before: the note was sent
  }
}

export function Thread({ thread, lines, people, staff, mayPost, label, focus, earlier }: { thread: string; lines: Line[]; people: Person[]; staff: Person[]; mayPost: boolean; label: string; focus: string; earlier: string | null }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Map<string, string>>(new Map()); // staff id -> the name as typed after @
  const [caret, setCaret] = useState(0);
  const key = useRef(fresh());
  const [busy, go] = useTransition();
  const [said, setSaid] = useState<string | null>(null);
  const [attached, setAttached] = useState<{ id: string; name: string; size: number; secs?: number; blob?: Blob }[]>([]);
  const [recording, setRecording] = useState(false);
  const [replyTo, setReplyTo] = useState<Line | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string; said: string | null } | null>(null);
  const [removing, setRemoving] = useState<Line | null>(null);
  const [removeSaid, setRemoveSaid] = useState<string | null>(null);
  const [seen, setSeen] = useState<{ line: Line; got: Seen | null } | null>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touched = useRef(false);
  const [uploading, setUploading] = useState(0);
  const pick = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLLIElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const [target, setTarget] = useState<Line | null>(null);
  const [made, setMade] = useState<string | null>(null);
  const [making, makeGo] = useTransition();

  // bring one line into view, lit for a moment; false when it is not among the lines drawn
  const jump = (id: string) => {
    const el = document.getElementById(`line-${id}`);
    if (!el) return false;
    el.scrollIntoView({ block: "center" });
    el.setAttribute("data-flash", "");
    setTimeout(() => el.removeAttribute("data-flash"), 1800);
    return true;
  };
  const openSeen = (m: Line) => {
    setSeen({ line: m, got: null });
    void seenBy(m.id).then((got) => setSeen((x) => (x && x.line.id === m.id ? { line: m, got } : x)));
  };
  const toOriginal = (id: string) => {
    if (!jump(id)) router.push(`/work/chat?t=${thread}&m=${id}&n=500`);
  };

  // the newest line in view when the chat opens (or the line a search found) and whenever a line is added
  const newest = lines.at(-1)?.id;
  const jumped = useRef("");
  useEffect(() => {
    if (focus && focus !== jumped.current && jump(focus)) {
      jumped.current = focus;
      return;
    }
    end.current?.scrollIntoView({ block: "end" });
  }, [newest, thread, focus]);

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
      const r = await sendMessage(thread, text, mentions, key.current, attached.map((a) => a.id), replyTo?.id ?? "");
      if (!r.ok) return setSaid(r.said);
      const voice = attached.find((a) => a.secs);
      setText("");
      setPicked(new Map());
      setAttached([]);
      setReplyTo(null);
      key.current = fresh();
      router.refresh();
      // a voice note's words: speech to text hears 30 seconds a call, so the browser sends the note in pieces cut at the quiet
      // (lib/voice-pieces.ts, ADR 0275) and keeps the words; the poll shows them. Without the recording at hand, the engine hears it whole.
      if (voice && r.message) void wordsOfVoice(r.message, voice.blob);
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-[var(--space-2)]">
      <ol aria-label={label} data-chat-lines className="m-0 flex min-h-0 flex-1 list-none flex-col gap-[var(--space-2)] overflow-y-auto p-0 pr-[var(--space-1)]">
        {lines.length === 0 ? <li className="text-[var(--ink-muted)]">No messages yet. Say hello.</li> : null}
        {earlier ? (
          <li className="text-center">
            <Link href={earlier} data-earlier>
              Show earlier messages
            </Link>
          </li>
        ) : null}
        {lines.map((m) =>
          m.system ? (
            <li key={m.id} id={`line-${m.id}`} data-kind="system" className="text-center text-[length:var(--text-caption)] text-[var(--ink-muted)]">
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
            <Card
              as="li"
              key={m.id}
              id={`line-${m.id}`}
              compact
              tone={m.mine ? undefined : "quiet"}
              data-kind="text"
              data-mine={m.mine ? "" : undefined}
              data-deleted={m.withdrawn ? "" : undefined}
              className={`flex max-w-9/10 flex-col gap-[var(--space-0)] ${m.mine ? "self-end" : "self-start"} data-[flash]:outline-2 data-[flash]:outline-[var(--action)]`}
              onPointerDown={(e: React.PointerEvent<HTMLLIElement>) => {
                // a finger held on a message opens its menu (a mouse uses the ⋯ button)
                touched.current = e.pointerType === "touch";
                if (!touched.current || m.withdrawn || (e.target as HTMLElement).closest("button, a, audio, summary, textarea, details")) return;
                const li = e.currentTarget;
                hold.current = setTimeout(() => ((li.querySelector("details") as HTMLDetailsElement | null)?.setAttribute("open", ""), (hold.current = null)), HOLD_MS);
              }}
              onPointerUp={() => hold.current && (clearTimeout(hold.current), (hold.current = null))}
              onPointerMove={() => hold.current && (clearTimeout(hold.current), (hold.current = null))}
              onPointerCancel={() => hold.current && (clearTimeout(hold.current), (hold.current = null))}
              onContextMenu={(e: React.MouseEvent) => touched.current && e.preventDefault()}
            >
              <p className="m-0 flex items-center gap-[var(--space-2)] text-[length:var(--text-caption)] text-[var(--ink-muted)]">
                <span>{m.mine ? "You" : m.author}</span>
                <span>{m.when}</span>
                {m.edited && !m.withdrawn ? <span data-edited>edited</span> : null}
                {!m.withdrawn ? (
                  <span className="ml-auto">
                    <Menu label={`More for the message from ${m.author} at ${m.when}`}>
                      <Items
                        line={m}
                        onDone={(e) => (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open")}
                        reply={() => (setReplyTo(m), box.current?.focus())}
                        copy={() => void navigator.clipboard?.writeText(m.body).catch(() => setSaid("Copy did not work on this browser."))}
                        edit={() => setEditing({ id: m.id, text: m.body, said: null })}
                        remove={() => (setRemoveSaid(null), setRemoving(m))}
                        task={() => (setMade(null), setTarget(m))}
                        seen={() => openSeen(m)}
                      />
                    </Menu>
                  </span>
                ) : null}
              </p>
              {m.replyTo ? (
                <button type="button" data-quote={m.replyTo} onClick={() => toOriginal(m.replyTo as string)} className="block min-h-[var(--tap)] w-full min-w-0 rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--surface)] px-[var(--space-2)] text-left text-[length:var(--text-secondary)]">
                  <strong className="block truncate">{m.replyAuthor || "Someone"}</strong>
                  <span className="block truncate text-[var(--ink-muted)]">{m.replyGone ? "Message deleted" : m.replyBody}</span>
                </button>
              ) : null}
              {editing?.id === m.id ? (
                <form
                  aria-label="Change your message"
                  className="grid gap-[var(--space-1)]"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const mine = editing;
                    go(async () => {
                      const r = await editMessage(mine.id, mine.text);
                      if (!r.ok) return setEditing({ ...mine, said: r.said });
                      setEditing(null);
                      router.refresh();
                    });
                  }}
                >
                  <textarea aria-label="Your message" rows={2} maxLength={4000} value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value, said: null })} className={`${FIELD} min-w-0 resize-y py-[var(--space-2)]`} />
                  {editing.said ? (
                    <p role="alert" className="m-0 text-[var(--state-late)]">
                      {editing.said}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-[var(--space-2)]">
                    <Button type="submit" disabled={busy}>
                      Save
                    </Button>
                    <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                      Cancel
                    </Button>
                  </div>
                </form>
              ) : (
                <p data-said className="m-0 whitespace-pre-line break-words text-[var(--ink)]">
                  {m.withdrawn ? <em>Message deleted</em> : <Words text={m.body} names={names} />}
                </p>
              )}
              {!m.withdrawn ? <ChatFiles files={m.files} /> : null}
              {!m.withdrawn && m.heard ? (
                <p data-heard className="m-0 text-[length:var(--text-secondary)] whitespace-pre-line break-words text-[var(--ink-muted)]">
                  Words heard: {m.heard}
                </p>
              ) : null}
              {m.mine && !m.withdrawn && m.seenOf ? (
                <button
                  type="button"
                  data-seen
                  onClick={() => openSeen(m)}
                  className="min-h-[var(--tap)] self-end text-[length:var(--text-caption)] text-[var(--ink-muted)] underline"
                >
                  Seen by {m.seenN ?? 0} of {m.seenOf}
                </button>
              ) : null}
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
          {replyTo ? (
            <p data-replying className="m-0 flex min-h-[var(--tap)] min-w-0 items-center gap-[var(--space-2)] rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--surface)] px-[var(--space-2)] text-[length:var(--text-secondary)]">
              <span className="min-w-0 flex-1 truncate">
                Replying to <strong>{replyTo.mine ? "yourself" : replyTo.author}</strong>: {replyTo.body.split("\n")[0] || (replyTo.files[0]?.mime.startsWith("audio/") ? "Voice note" : "Attachment")}
              </span>
              <button type="button" aria-label="Do not reply" onClick={() => setReplyTo(null)} className="min-h-[var(--tap)] min-w-[var(--tap)]">
                ×
              </button>
            </p>
          ) : null}
          {attached.length || uploading ? (
            <ul aria-label="Files to send" data-attached className="m-0 flex list-none flex-wrap gap-[var(--space-1)] p-0">
              {attached.map((a) => (
                <li key={a.id} className="flex min-h-[var(--tap)] items-center gap-[var(--space-1)] rounded-[var(--radius-pill)] bg-[var(--surface)] px-[var(--space-2)] text-[length:var(--text-secondary)]">
                  <span className="min-w-0 break-all">{a.secs ? `Voice note · ${clock(a.secs)}` : a.name}</span>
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
            {!recording ? (
              <Button type="button" variant="outline" aria-label="Attach a photo or file" disabled={busy} onClick={() => pick.current?.click()}>
                Attach
              </Button>
            ) : null}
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
              className={`${FIELD} max-h-40 min-w-0 flex-1 resize-none py-[var(--space-2)] ${recording ? "hidden" : ""}`}
            />
            <VoiceButton
              thread={thread}
              disabled={busy || uploading > 0}
              onRecording={setRecording}
              onSaid={setSaid}
              onReady={(v) => setAttached((a) => [...a, v])}
            />
            {!recording ? (
              <ActionButton kind="send" primary disabled={busy || uploading > 0 || (!text.trim() && !attached.length)} data-send>
                Send
              </ActionButton>
            ) : null}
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

      <TaskDialog
        target={target}
        made={made}
        making={making}
        staff={staff}
        onClose={() => setTarget(null)}
        onSubmit={(f) =>
          target &&
          makeGo(async () => {
            const r = await makeTask(target.id, String(f.get("title") ?? ""), String(f.get("owner") ?? ""), String(f.get("due") ?? ""));
            if (!r.ok) return setMade(r.said);
            setTarget(null);
            router.refresh();
          })
        }
      />
      <DeleteDialog
        line={removing}
        said={removeSaid}
        busy={busy}
        onClose={() => setRemoving(null)}
        onConfirm={() =>
          removing &&
          go(async () => {
            const r = await deleteMessage(removing.id);
            if (!r.ok) return setRemoveSaid(r.said);
            setRemoving(null);
            router.refresh();
          })
        }
      />
      <SeenDialog seen={seen} onClose={() => setSeen(null)} />
    </div>
  );
}

