// The files of one chat message (ADR 0260): a picture as a small preview that opens full size, anything else as a named link with its size.
// Served by the chat's file route, which checks who may read the chat. Used by the chat and by a task's conversation.
import type { ReactNode } from "react";

export type ChatFile = { file_id: string; name: string; mime: string; size: number };

const PICTURE = new Set(["image/jpeg", "image/png", "image/webp"]);

export const sizeWords = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function ChatFiles({ files }: { files: readonly ChatFile[] }): ReactNode {
  if (!files.length) return null;
  return (
    <ul aria-label="Files" data-chat-files className="m-0 flex list-none flex-wrap gap-[var(--space-2)] p-0">
      {files.map((f) => (
        <li key={f.file_id} data-file={f.file_id} className="min-w-0">
          {PICTURE.has(f.mime) ? (
            <a href={`/work/chat/file?f=${f.file_id}`} target="_blank" rel="noreferrer" aria-label={`Open the picture ${f.name}`} className="block">
              {/* eslint-disable-next-line @next/next/no-img-element -- a private, database-served picture: not an optimisable static image */}
              <img src={`/work/chat/file?f=${f.file_id}`} alt={f.name} loading="lazy" className="max-h-40 max-w-full rounded-[var(--radius-control)] border border-[var(--line)]" />
            </a>
          ) : (
            <a href={`/work/chat/file?f=${f.file_id}&save=1`} download className="inline-flex min-h-[var(--tap)] items-center gap-[var(--space-1)] break-all text-[var(--action-soft-ink)]">
              {f.name} <span className="whitespace-nowrap text-[length:var(--text-caption)] text-[var(--ink-muted)]">({sizeWords(f.size)})</span>
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
