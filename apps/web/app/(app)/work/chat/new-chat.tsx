"use client";

// Chat's "New chat" (a direct chat with one person) and, for whoever holds `events`, "New room" (a name and who is in it).
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Dialog } from "@/components/dialog";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/action";
import { startDirect, startRoom, type Made } from "./actions";

const FIELD = "min-h-[var(--tap)] rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] px-[var(--space-2)] text-[var(--ink)]";
const LABEL = "grid gap-[var(--space-1)] text-[length:var(--text-label)] text-[var(--ink-muted)]";
type Person = { id: string; name: string };

export function NewChat({ people, rooms, show }: { people: Person[]; rooms: boolean; show: string }) {
  const router = useRouter();
  const [open, setOpen] = useState<"direct" | "room" | null>(null);
  const [busy, go] = useTransition();
  const [said, setSaid] = useState<Made | null>(null);
  const opened = (r: Made) => {
    setSaid(r);
    if (r.ok && r.thread) {
      setOpen(null);
      router.push(`/work/chat?t=${r.thread}${show ? `&show=${show}` : ""}`);
    }
  };
  return (
    <>
      <span className="flex flex-wrap gap-[var(--space-2)]">
        <ActionButton kind="make" primary type="button" onClick={() => (setSaid(null), setOpen("direct"))} data-new-chat>
          New chat
        </ActionButton>
        {rooms ? (
          <Button type="button" variant="outline" onClick={() => (setSaid(null), setOpen("room"))} data-new-room>
            New room
          </Button>
        ) : null}
      </span>
      <Dialog open={open === "direct"} onClose={() => setOpen(null)} title="New chat">
        <form
          className="grid gap-[var(--space-3)]"
          aria-label="New chat"
          onSubmit={(e) => {
            e.preventDefault();
            const who = String(new FormData(e.currentTarget).get("who") ?? "");
            go(async () => opened(await startDirect(who)));
          }}
        >
          <label className={LABEL}>
            Who do you want to talk to?
            <select name="who" required defaultValue="" className={FIELD}>
              <option value="" disabled>
                Choose a person
              </option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          {said && !said.ok ? <p role="alert" className="m-0 text-[var(--state-late)]">{said.said}</p> : null}
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <ActionButton kind="make" primary disabled={busy}>{busy ? "Opening…" : "Open chat"}</ActionButton>
            <Button type="button" variant="outline" onClick={() => setOpen(null)}>Cancel</Button>
          </div>
        </form>
      </Dialog>
      <Dialog open={open === "room"} onClose={() => setOpen(null)} title="New room">
        <form
          className="grid gap-[var(--space-3)]"
          aria-label="New room"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            go(async () => opened(await startRoom(String(f.get("title") ?? ""), f.getAll("add").map(String))));
          }}
        >
          <label className={LABEL}>
            Name of the room
            <input name="title" required maxLength={80} className={FIELD} placeholder="Annual Day helpers" />
          </label>
          <fieldset className="m-0 grid gap-[var(--space-1)] border-0 p-0">
            <legend className="text-[length:var(--text-label)] text-[var(--ink-muted)]">Who is in it</legend>
            <div className="grid max-h-64 gap-[var(--space-0)] overflow-y-auto sm:grid-cols-2">
              {people.map((p) => (
                <label key={p.id} className="flex min-h-[var(--tap)] items-center gap-[var(--space-2)]">
                  <input type="checkbox" name="add" value={p.id} /> {p.name}
                </label>
              ))}
            </div>
          </fieldset>
          {said && !said.ok ? <p role="alert" className="m-0 text-[var(--state-late)]">{said.said}</p> : null}
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <ActionButton kind="make" primary disabled={busy}>{busy ? "Making…" : "Make the room"}</ActionButton>
            <Button type="button" variant="outline" onClick={() => setOpen(null)}>Cancel</Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
