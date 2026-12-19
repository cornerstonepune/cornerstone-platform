"use client";

// The parts of an open chat that need no state of the thread (ADR 0261): the @names, a message's menu items, and the three windows
// (make a task, delete, seen by). Split from thread.tsx at its line ceiling.
import { useState, type ReactNode } from "react";
import { Dialog } from "@/components/dialog";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/action";
import type { Seen } from "./actions";
import type { ChatFile } from "./files";

export type Line = {
  id: string;
  mine: boolean;
  author: string;
  system: boolean;
  body: string;
  when: string;
  task: string | null;
  withdrawn: boolean;
  files: ChatFile[];
  replyTo: string | null;
  replyAuthor: string;
  replyBody: string;
  replyGone: boolean;
  edited: boolean;
  /** Until when (ms) the writer may still edit; the database decides, this only decides whether to offer it. */
  editUntil: number | null;
  heard: string | null;
  seenN: number | null;
  seenOf: number | null;
  mayRemove: boolean;
};

export type Person = { id: string; name: string };

export const FIELD = "min-h-[var(--tap)] rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] px-[var(--space-2)] text-[var(--ink)]";
export const LABEL = "grid gap-[var(--space-1)] text-[length:var(--text-label)] text-[var(--ink-muted)]";
export const fresh = () => (typeof globalThis.crypto?.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

// A picture wider than this is scaled down in the browser before it is sent. This database is on a small plan with a tight disk budget and
// every file is kept in it (4 MB at most): a phone photo is 3 to 6 MB at 4000 px, a 1600 px one is a few hundred KB and reads the same on a screen.
export const WIDEST = 1600;
export const MOST = 4 * 1024 * 1024 - 64 * 1024;
const SCALED = new Set(["image/jpeg", "image/png", "image/webp"]);
export const ACCEPT = "image/*,application/pdf,.pdf,.doc,.docx,.xls,.xlsx,.pptx,.txt,.csv,.heic,.heif";

export async function shrunk(file: File): Promise<File> {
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
export function Words({ text, names }: { text: string; names: string[] }): ReactNode {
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


/** The items of a message's menu, drawn each time the menu opens (so "Edit" is offered by the clock of that moment). */
export function Items({ line: m, onDone, reply, copy, edit, remove, task, seen }: { line: Line; onDone: (e: React.MouseEvent<HTMLButtonElement>) => void; reply: () => void; copy: () => void; edit: () => void; remove: () => void; task: () => void; seen: () => void }): ReactNode {
  const [now] = useState(Date.now); // the clock when the menu opens
  const canEdit = m.mine && m.editUntil !== null && now < m.editUntil && m.body.trim() !== "";
  const item = (words: string, run: () => void, extra?: string) => (
    <Button
      type="button"
      variant="ghost"
      data-menu-item={extra ?? words}
      onClick={(e) => {
        onDone(e);
        run();
      }}
    >
      {words}
    </Button>
  );
  return (
    <>
      {item("Reply", reply)}
      {m.body.trim() ? item("Copy", copy) : null}
      {canEdit ? item("Edit", edit) : null}
      {m.mayRemove ? item("Delete", remove) : null}
      {item("Make it a task", task)}
      {m.mine && m.seenOf ? item("Seen by", seen) : null}
    </>
  );
}

/** Make a line a task. */
export function TaskDialog({ target, made, making, staff, onSubmit, onClose }: { target: Line | null; made: string | null; making: boolean; staff: Person[]; onSubmit: (f: FormData) => void; onClose: () => void }) {
  return (
  <Dialog open={!!target} onClose={onClose} title="Make it a task">
    {target ? (
      <form
        aria-label="Make it a task"
        className="grid gap-[var(--space-3)]"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(new FormData(e.currentTarget));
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
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    ) : null}
  </Dialog>
  );
}

/** Delete one message, after asking. */
export function DeleteDialog({ line, said, busy, onConfirm, onClose }: { line: Line | null; said: string | null; busy: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
  <Dialog open={!!line} onClose={onClose} title="Delete this message?">
    {line ? (
      <div className="grid gap-[var(--space-3)]">
        <p className="m-0">
          {line.mine ? "It" : `${line.author}'s message`} will show as “Message deleted” for everyone in this chat.
        </p>
        {said ? (
          <p role="alert" className="m-0 text-[var(--state-late)]">
            {said}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-[var(--space-2)]">
          <Button
            type="button"
            variant="destructive"
            disabled={busy}
            data-delete-confirm
            onClick={onConfirm}
          >
            Delete message
          </Button>
          <Button type="button" variant="outline" onClick={onClose}>
            Keep it
          </Button>
        </div>
      </div>
    ) : null}
  </Dialog>

  );
}

/** Who has read one of one's own messages. */
export function SeenDialog({ seen, onClose }: { seen: { line: Line; got: Seen | null } | null; onClose: () => void }) {
  return (
  <Dialog open={!!seen} onClose={onClose} title="Seen by">
    {seen ? (
      !seen.got ? (
        <p role="status" className="m-0 text-[var(--ink-muted)]">
          Looking…
        </p>
      ) : !seen.got.ok ? (
        <p role="alert" className="m-0 text-[var(--state-late)]">
          {seen.got.said}
        </p>
      ) : (
        <div className="grid gap-[var(--space-3)]" data-seen-list>
          {[
            ["Seen", seen.got.people?.filter((p) => p.seen) ?? []],
            ["Not yet", seen.got.people?.filter((p) => !p.seen) ?? []],
          ].map(([heading, list]) => (
            <section key={heading as string} aria-label={heading as string}>
              <h3 className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">
                {heading as string} ({(list as { id: string }[]).length})
              </h3>
              {(list as { id: string; name: string; at: string | null }[]).length ? (
                <ul className="m-0 grid list-none gap-[var(--space-1)] p-0">
                  {(list as { id: string; name: string; at: string | null }[]).map((p) => (
                    <li key={p.id} className="min-h-[var(--tap)] content-center">
                      {p.name}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="m-0 text-[var(--ink-muted)]">Nobody.</p>
              )}
            </section>
          ))}
        </div>
      )
    ) : null}
  </Dialog>
  );
}
