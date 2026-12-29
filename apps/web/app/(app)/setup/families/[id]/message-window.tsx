"use client";

import { useState } from "react";
import { TellButton } from "@/app/(app)/fees/care/tell-button";
import { Dialog } from "@/components/dialog";
import { PickOne } from "@/components/pick-one";
import { ActionAnchor, ActionButton } from "@/components/ui/action";
import { SignInLink } from "./sign-in-link";

export type To = { id: string; first: string; relation: string | null; phone: boolean; live: boolean };
export type Remind = { due: string; links: { first: string; href: string; words: string }[]; payLink: boolean } | { none: string };
type About = "fees" | "booking" | "form" | "link" | "other";

const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";

/** One window for everything the school sends one family by hand (ADR 0308; Nimish, 29 Dec: "What do I WhatsApp them?"):
 *  to which parent, about what, and the words. Nothing is sent from here: WhatsApp opens with the words filled in and the office presses send
 *  there. `start` "fees": the Fees tab's Send a reminder, opened on the reminder. `booking`: the month whose daycare booking is open. `forms`: the
 *  children whose onboarding form is not signed. */
export function MessageWindow({ family, title, to, remind, booking, forms, start }: {
  family: string; title: string; to: readonly To[]; remind: Remind | null; booking: string | null; forms: readonly { id: string; first: string; again: boolean }[]; start?: "fees";
}) {
  const [open, setOpen] = useState(false);
  const reach = to.filter((p) => p.phone);
  const [who, setWho] = useState(reach[0]?.id ?? "");
  const abouts: { value: About; label: string }[] = [
    ...(remind ? [{ value: "fees" as const, label: "Fee reminder" }] : []),
    ...(booking ? [{ value: "booking" as const, label: "Daycare booking" }] : []),
    ...(forms.length ? [{ value: "form" as const, label: "Onboarding form" }] : []),
    { value: "link", label: "Sign-in link" },
    { value: "other", label: "Something else" },
  ];
  const [about, setAbout] = useState<About>(start ?? (remind && "due" in remind ? "fees" : "other"));
  const p = reach.find((x) => x.id === who);
  const mine = remind && "due" in remind && p ? remind.links.find((l) => l.first === p.first) : undefined;
  return (
    <>
      <ActionButton type="button" kind="send" onClick={() => setOpen(true)}>{start ? "Send a reminder" : "Message"}</ActionButton>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Message the ${title}`}>
        {!p ? (
          <p>No parent of this family has a phone number on record. Add one before you write to them.</p>
        ) : (
          <div className="grid gap-[var(--space-3)]">
            <PickOne name="to" label="To" value={who} onPick={setWho} options={to.map((x) => ({ value: x.id, off: !x.phone, label: `${x.first}${x.relation ? `, ${x.relation.toLowerCase()}` : ""}${x.phone ? "" : " (no phone)"}` }))} />
            <PickOne name="about" label="About" value={about} onPick={(v) => setAbout(v as About)} options={abouts} />
            {about === "fees" && remind ? (
              "none" in remind ? <p>{remind.none}</p> : mine ? (
                <>
                  <div className="b-field">
                    <label htmlFor={`words-${start ?? "any"}`}>Message</label>
                    <textarea id={`words-${start ?? "any"}`} rows={9} readOnly value={mine.words} />
                  </div>
                  {remind.payLink ? <p className={MUTED}>The family&rsquo;s own payment link is added when WhatsApp opens.</p> : null}
                  <div><ActionAnchor kind="send" icon="whatsapp" primary href={mine.href} target="_blank" rel="noopener">Remind {p.first} on WhatsApp</ActionAnchor></div>
                </>
              ) : <p>There is no reminder for {p.first}. Pick the other parent.</p>
            ) : null}
            {about === "booking" && booking ? (
              <>
                <p>WhatsApp opens with the words and {p.first}&rsquo;s own link to book daycare and clubs.</p>
                <div><TellButton href={`/fees/care/invite/${p.id}?month=${booking}`} parent={p.first} words="Send daycare booking link" /></div>
              </>
            ) : null}
            {about === "form" ? (
              <>
                <p>WhatsApp opens with the words and the link to the form the parent fills after admission.</p>
                <div className="flex flex-wrap gap-[var(--space-2)]">
                  {forms.map((c) => (
                    <ActionAnchor key={c.id} kind="send" icon="whatsapp" href={`/setup/families/joining/${c.id}`} target="_blank" rel="noopener" aria-label={`${c.again ? "Resend" : "Send"} the Onboarding Form for ${c.first}`}>
                      {c.again ? "Resend" : "Send"} {c.first}&rsquo;s form
                    </ActionAnchor>
                  ))}
                </div>
              </>
            ) : null}
            {about === "link" ? (
              <>
                <p>{p.first}&rsquo;s own link opens the parent app without a password. Copy it, then paste it into a message to {p.first}.</p>
                <SignInLink key={p.id} family={family} parent={p.id} first={p.first} live={p.live} />
              </>
            ) : null}
            {about === "other" ? (
              <>
                <p>WhatsApp opens {p.first}&rsquo;s chat with nothing written.</p>
                <div><ActionAnchor kind="send" icon="whatsapp" primary href={`/setup/families/whatsapp/${p.id}`} target="_blank" rel="noopener">WhatsApp {p.first}</ActionAnchor></div>
              </>
            ) : null}
            {about === "link" ? null : <p className={MUTED}>Nothing is sent from here. You press send in WhatsApp.</p>}
          </div>
        )}
      </Dialog>
    </>
  );
}
