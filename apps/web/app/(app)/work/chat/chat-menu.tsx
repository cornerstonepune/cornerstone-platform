"use client";

// A chat's own menu (ADR 0261): mute it for 8 hours, a week or always, or unmute. A muted chat sends no push, except for a mention of the person.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Menu } from "@/components/ui/menu";
import { muteChat } from "./actions";

const WAYS: [string, string][] = [
  ["8h", "Mute for 8 hours"],
  ["1w", "Mute for 1 week"],
  ["always", "Mute always"],
];

export function ChatMenu({ thread, muted, until }: { thread: string; muted: boolean; until: string }) {
  const router = useRouter();
  const [said, setSaid] = useState<string | null>(null);
  const [, go] = useTransition();
  const pick = (e: React.MouseEvent<HTMLButtonElement>, how: string) => {
    (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open");
    setSaid(null);
    go(async () => {
      const r = await muteChat(thread, how);
      if (!r.ok) return setSaid(r.said);
      router.refresh();
    });
  };
  return (
    <>
      {muted ? (
        <span data-muted title={until} className="rounded-[var(--radius-pill)] bg-[var(--surface)] px-[var(--space-1)] text-[length:var(--text-caption)] whitespace-nowrap text-[var(--ink-muted)]">
          Muted {until}
        </span>
      ) : null}
      <Menu label="Mute options for this chat" data-chat-menu>
        {muted ? (
          <Button type="button" variant="ghost" onClick={(e) => pick(e, "unmute")}>
            Unmute
          </Button>
        ) : null}
        {WAYS.map(([how, words]) => (
          <Button key={how} type="button" variant="ghost" onClick={(e) => pick(e, how)}>
            {words}
          </Button>
        ))}
      </Menu>
      {said ? (
        <span role="alert" className="text-[length:var(--text-caption)] text-[var(--state-late)]">
          {said}
        </span>
      ) : null}
    </>
  );
}
