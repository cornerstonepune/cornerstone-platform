"use client";

// A draft's three steps on its row (ADR 0243), each in the kit Dialog: Test (to the person's own phone and email), Approve and send (an
// Owner, saying how many go each way), Stop (nothing still waiting is sent).
import { useState, useTransition } from "react";
import { Dialog } from "@/components/dialog";
import { Notice } from "@/components/parts";
import { ActionButton } from "@/components/ui/action";
import { Button } from "@/components/ui/button";
import { approveMessage, sendTest, stopMessage, type Said } from "./actions";

function Step({ label, title, kind, primary, act, children, id }: { label: string; title: string; kind?: "send" | "sign"; primary?: boolean; act: (f: FormData) => Promise<Said>; children: React.ReactNode; id: string }) {
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const [busy, start] = useTransition();
  return (
    <>
      {kind ? (
        <ActionButton kind={kind} primary={primary} small type="button" onClick={() => setOpen(true)}>
          {label}
        </ActionButton>
      ) : (
        <Button type="button" variant="outline" onClick={() => setOpen(true)}>
          {label}
        </Button>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title={title}>
        <form action={(f) => start(async () => setSaid(await act(f)))} className="grid gap-[var(--space-3)]">
          <input type="hidden" name="id" value={id} />
          {children}
          {said ? <Notice tone={said.ok ? "neem" : "terracotta"} alert={!said.ok}>{said.said}</Notice> : null}
          <div className="flex flex-wrap gap-[var(--space-2)]">
            {said?.ok ? (
              <Button type="button" onClick={() => setOpen(false)}>
                Done
              </Button>
            ) : (
              <Button type="submit" disabled={busy}>
                {busy ? "Working…" : label}
              </Button>
            )}
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Close
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

export function TestStep({ id, email, ways }: { id: string; email: string; ways: string[] }) {
  return (
    <Step id={id} label="Send a test" title="Send a test to yourself" kind="send" act={sendTest}>
      <p className="m-0">It goes only to you, exactly as parents will get it. The send to parents stays locked until every way arrives.</p>
      {ways.includes("whatsapp") ? (
        <div className="b-field">
          <label htmlFor={`t-phone-${id}`}>Your WhatsApp number</label>
          <input id={`t-phone-${id}`} name="phone" inputMode="tel" required placeholder="98xxxxxxxx" />
        </div>
      ) : null}
      {ways.includes("email") ? (
        <div className="b-field">
          <label htmlFor={`t-email-${id}`}>Your email</label>
          <input id={`t-email-${id}`} name="email" type="email" required defaultValue={email} />
        </div>
      ) : null}
    </Step>
  );
}

export function ApproveStep({ id, said }: { id: string; said: string }) {
  return (
    <Step id={id} label="Approve and send" title="Send this to parents?" kind="sign" primary act={approveMessage}>
      <p className="m-0">{said}</p>
      <p className="m-0">It cannot be unsent. Email and WhatsApp go out a few each minute; Stop halts whatever is still waiting.</p>
    </Step>
  );
}

export function StopStep({ id }: { id: string }) {
  return (
    <Step id={id} label="Stop" title="Stop this message?" act={stopMessage}>
      <p className="m-0">Nothing still waiting is sent. What already went stays sent.</p>
    </Step>
  );
}
