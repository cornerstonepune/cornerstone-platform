"use client";

// Inside the bell (ADR 0237): turn on phone alerts for parent tickets on this device. The logic is lib/use-phone-alerts.ts, shared with
// the "Get alerts on this phone" card (ADR 0262).
import { ALERT_WORDS, usePhoneAlerts } from "@/lib/use-phone-alerts";

export function PhoneAlerts() {
  const { state, on, off } = usePhoneAlerts();
  if (state === "loading" || state === "none") return null;
  if (state === "install-first" || state === "blocked") return <p data-phone-alerts={state} className="px-[var(--space-2)] text-[var(--ink-muted)]">{ALERT_WORDS[state]}</p>;
  return (
    <div data-phone-alerts={state} className="flex flex-col gap-[var(--space-1)] border-t border-[var(--line)] px-[var(--space-2)] pt-[var(--space-2)]">
      <button type="button" onClick={state === "on" ? off : on} className="b-btn self-start">
        {state === "on" ? "Turn off phone alerts" : "Turn on phone alerts"}
      </button>
      <span className="text-[var(--ink-muted)]">{state === "on" ? "This device is told when a parent writes, and when a reply is late." : state === "failed" ? ALERT_WORDS.failed : "Get told on this device when a parent writes."}</span>
    </div>
  );
}
