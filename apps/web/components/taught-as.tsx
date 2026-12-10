import type { ReactNode } from "react";

// An objective's words with the topic name educators taught it under beneath, in the quiet caption (handoff docs/loop/handoff/taught-as.md), so a renamed
// topic is still recognised. Nothing shows under it when the old name is missing or the same as the new words.
export function TaughtAs({ title, taught, children }: { title: string; taught: string | null | undefined; children?: ReactNode }) {
  const old = taught?.trim();
  return (
    <>
      {children ?? title}
      {old && old.toLowerCase() !== title.trim().toLowerCase() ? <span className="b-caption block">Taught as: {old}</span> : null}
    </>
  );
}
