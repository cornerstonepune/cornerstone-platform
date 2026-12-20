"use client";

// Check-in, step 1 of the day (ADR 0239). On the school's Wi-Fi with no check-in yet today, the page asks at once in a dialog
// ("You're at school?"); one tap checks in. Anywhere else the step holds the same button, so a teacher on mobile data still
// checks in. School setup sees "This is the school's Wi-Fi" until the school's address is known.
import { useState, useTransition } from "react";
import { Dialog } from "@/components/dialog";
import { ActionButton } from "@/components/ui/action";
import { checkIn, thisIsSchoolWifi } from "./checkin-actions";

export function CheckInButton({ atSchool, mayNameWifi, firstName }: { atSchool: boolean; mayNameWifi: boolean; firstName: string }) {
  const [asked, setAsked] = useState(atSchool);
  const [said, setSaid] = useState<string | null>(null);
  const [pending, go] = useTransition();
  const press = () =>
    go(async () => {
      const r = await checkIn();
      if (!r.ok) setSaid("You were not checked in. Try again.");
      else setAsked(false);
    });
  const name = () =>
    go(async () => {
      const r = await thisIsSchoolWifi();
      setSaid(r.ok ? "Saved: phones on this Wi-Fi are now asked to check in." : "This Wi-Fi could not be saved.");
    });
  return (
    <div className="b-flow-checkin" data-checkin={atSchool ? "wifi" : "button"}>
      <p className="b-flow-line">{atSchool ? "You are on the school Wi-Fi." : "Tap when you reach school."}</p>
      <ActionButton kind="sign" primary type="button" disabled={pending} onClick={press} data-checkin-press="">
        Check me in
      </ActionButton>
      {mayNameWifi && !atSchool ? (
        <button type="button" className="b-flow-quiet" disabled={pending} onClick={name} data-school-wifi="">
          This is the school&apos;s Wi-Fi
        </button>
      ) : null}
      {said ? <p className="b-flow-line" role="status">{said}</p> : null}
      <Dialog open={asked} onClose={() => setAsked(false)} title={`Good morning${firstName ? `, ${firstName}` : ""}. You're at school?`}>
        <p className="b-flow-line">This device is on the school Wi-Fi. One tap checks you in for today.</p>
        <div className="b-flow-row">
          <ActionButton kind="sign" primary type="button" disabled={pending} onClick={press} data-checkin-confirm="">
            Yes, check me in
          </ActionButton>
          <button type="button" className="btn secondary" onClick={() => setAsked(false)}>
            Not now
          </button>
        </div>
      </Dialog>
    </div>
  );
}
