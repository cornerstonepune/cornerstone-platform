"use client";

import { startTransition, useActionState, useState } from "react";
import { Dialog } from "@/components/dialog";
import { Notice } from "@/components/parts";
import { PickOne } from "@/components/pick-one";
import { ActionButton } from "@/components/ui/action";
import { Button } from "@/components/ui/button";
import { raiseTicket } from "./actions";

export type RaiseGroup = { label: string; types: { code: string; label: string; who: string }[] };

const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";

/** Raise a ticket for a parent (ADR 0308): what they said on the phone or at the gate, written down where the family is. The type says who
 *  answers and by when, as it does for the parent's own form. `day`: today, the first day an absence starts from. */
export function RaiseWindow({ family, title, parents, kids, groups, day }: { family: string; title: string; parents: readonly { id: string; first: string }[]; kids: readonly { id: string; first: string }[]; groups: readonly RaiseGroup[]; day: string }) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState("");
  const [said, act, busy] = useActionState(raiseTicket, null);
  const chosen = groups.flatMap((g) => g.types).find((t) => t.code === type);
  return (
    <>
      <Button type="button" variant="outline" icon="tickets" onClick={() => setOpen(true)}>Raise a ticket</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Raise a ticket for the ${title}`}>
        <form
          aria-label="Raise a ticket"
          className="grid gap-[var(--space-3)]"
          onSubmit={(e) => {
            // sent by hand, so a refusal keeps every word that was typed
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            startTransition(() => act(data));
          }}
        >
          {said && !said.ok ? <Notice tone="terracotta" alert>{said.said}</Notice> : null}
          <input type="hidden" name="family" value={family} />
          {parents.length > 1 ? <PickOne name="parent" label="Who said it?" start={parents[0].id} options={parents.map((p) => ({ value: p.id, label: p.first }))} /> : <input type="hidden" name="parent" value={parents[0]?.id ?? ""} />}
          {kids.length > 1 ? (
            <PickOne name="child" label="About which child?" start="all" options={[...kids.map((k) => ({ value: k.id, label: k.first })), { value: "all", label: kids.length === 2 ? "Both" : "All of them" }]} />
          ) : (
            <input type="hidden" name="child" value={kids[0]?.id ?? "all"} />
          )}
          <div className="b-field">
            <label htmlFor="ticket-type">What is it about?</label>
            <select id="ticket-type" name="type" required value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">Choose one</option>
              {groups.map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.types.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
          {type === "absence" ? (
            <div className="grid grid-cols-2 gap-[var(--space-2)]">
              <div className="b-field"><label htmlFor="ticket-from">First day away</label><input id="ticket-from" type="date" name="from" required defaultValue={day} /></div>
              <div className="b-field"><label htmlFor="ticket-to">Last day away</label><input id="ticket-to" type="date" name="to" required defaultValue={day} /></div>
            </div>
          ) : null}
          <div className="b-field">
            <label htmlFor="ticket-body">What did they say?</label>
            <textarea id="ticket-body" name="body" rows={4} maxLength={2000} required />
          </div>
          <p className={MUTED}>{chosen ? `It goes to ${chosen.who}. ` : ""}The parent can read these words in their app.</p>
          <div><ActionButton kind="send" icon="tickets" primary disabled={busy}>Raise the ticket</ActionButton></div>
        </form>
      </Dialog>
    </>
  );
}
