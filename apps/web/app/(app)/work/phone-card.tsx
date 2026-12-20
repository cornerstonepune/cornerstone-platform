"use client";

import { useState } from "react";
import { alertArrived, testAlert } from "@/app/push-actions";
import { ALERT_WORDS, usePhoneAlerts } from "@/lib/use-phone-alerts";

type Step = "ask" | "sent" | "no";

/** "Get alerts on this phone" (ADR 0262), at the top of On me and of Work chat: the three steps in order, for a device the school has not proved yet
 *  (no saved subscription, or one nobody has tested). Install first on an iPhone; Allow alerts; Send me a test alert; then "It arrived" stamps the
 *  device, "It didn't arrive" shows plain fixes. Gone once this device is proved. */
export function PhoneCard() {
  const { state, endpoint, proved, setProved, on } = usePhoneAlerts();
  const [step, setStep] = useState<Step>("ask");
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  if (state === "loading" || state === "none" || (state === "on" && proved)) return null;

  const test = async () => {
    setBusy(true);
    const r = await testAlert();
    setBusy(false);
    setSaid(r.said);
    setStep(r.ok ? "sent" : "no");
  };
  const arrived = async () => {
    if (await alertArrived(endpoint)) setProved(true);
    else setSaid("This phone is not saved yet. Turn alerts on again.");
  };
  return (
    <section aria-label="Get alerts on this phone" data-phone-card={state} data-step={step} className="mb-[var(--space-3)] grid gap-[var(--space-2)] rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--panel)] p-[var(--space-3)]">
      <h2 className="text-[length:var(--text-title-section)] font-semibold">Get alerts on this phone</h2>
      {state === "install-first" || state === "blocked" ? <p>{ALERT_WORDS[state]}</p> : null}
      {state === "off" || state === "failed" ? (
        <>
          <p>{state === "failed" ? ALERT_WORDS.failed : "Urgent tasks, your morning list and new chat messages reach this phone, as they do on WhatsApp."}</p>
          <button type="button" className="b-btn self-start min-h-[var(--tap)]" onClick={on}>Allow alerts</button>
        </>
      ) : null}
      {state === "on" && step === "ask" ? (
        <>
          <p>Alerts are on for this phone. Check that one arrives.</p>
          <button type="button" className="b-btn self-start min-h-[var(--tap)]" disabled={busy} onClick={test}>Send me a test alert</button>
        </>
      ) : null}
      {state === "on" && step === "sent" ? (
        <>
          <p role="status">{said} Did it arrive?</p>
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <button type="button" className="b-btn min-h-[var(--tap)]" onClick={arrived}>It arrived</button>
            <button type="button" className="b-btn min-h-[var(--tap)]" onClick={() => setStep("no")}>It didn&apos;t arrive</button>
          </div>
        </>
      ) : null}
      {state === "on" && step === "no" ? (
        <div data-fixes="">
          {said ? <p role="status">{said}</p> : null}
          <p>If it did not arrive:</p>
          <ul className="list-disc pl-[var(--space-4)]">
            <li>Turn on notifications for Cornerstone (or for your browser) in the phone&apos;s settings.</li>
            <li>On an iPhone, open Cornerstone from the Home Screen icon, not from the browser.</li>
            <li>Turn off Focus or Do Not Disturb, then try again.</li>
          </ul>
          <button type="button" className="b-btn min-h-[var(--tap)]" disabled={busy} onClick={test}>Send me a test alert again</button>
        </div>
      ) : null}
    </section>
  );
}
