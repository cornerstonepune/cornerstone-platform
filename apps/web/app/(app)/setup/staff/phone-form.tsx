"use client";

import { useActionState, useId } from "react";
import { savePhone } from "./actions";

/** The person's WhatsApp number on Staff (ADR 0260): one box and Save; the database's own words come back under it. */
export function PhoneForm({ staffId, phone, confirmed }: { staffId: string; phone: string | null; confirmed: boolean }) {
  const id = useId();
  const [said, act, busy] = useActionState(savePhone, null);
  return (
    <form action={act} aria-label="WhatsApp number" className="grid max-w-md gap-[var(--space-2)]" data-phone-form>
      <input type="hidden" name="staff_id" value={staffId} />
      <label htmlFor={`${id}-phone`} className="text-[length:var(--text-label)]">
        WhatsApp number
      </label>
      <div className="flex gap-[var(--space-2)]">
        <input id={`${id}-phone`} name="phone" className="input" inputMode="tel" autoComplete="off" defaultValue={phone ?? ""} placeholder="98765 43210" />
        <button type="submit" className="b-btn" disabled={busy}>
          Save
        </button>
      </div>
      <p className="b-caption">
        {phone ? (confirmed ? "Confirmed by them on WhatsApp." : "Not confirmed yet: they are asked on their first WhatsApp.") : "No number yet: the morning note goes by email."}
      </p>
      {said ? (
        <p role="status" className="b-caption" data-said={said.ok ? "ok" : "no"}>
          {said.said}
        </p>
      ) : null}
    </form>
  );
}
