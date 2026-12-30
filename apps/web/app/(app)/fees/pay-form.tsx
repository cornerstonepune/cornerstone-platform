import { KeepTyped } from "@/components/keep-typed";
import { forOptions } from "@/lib/fee-services";
import { ActionButton } from "@/components/ui/action";
import { recordPayment } from "./actions";
import type { Option } from "./data";

const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
/** What the Fees list was narrowed to, sent along so a saved payment comes back to the same list. */
export const KEPT = ["q", "status", "year", "page", "grade", "class", "age", "service"] as const;

/** Why a payment was not saved, in words. */
export const PAY_REFUSED: Record<string, string> = {
  family: "Choose the family.",
  amount: "The amount must be more than 0.",
  date: "The date is not a date.",
  route: "Choose transfer, cheque or cash.",
  cheque: "A cheque is recorded with its number.",
  cash: "Cash is recorded with its receipt number.",
  transfer: "A bank transfer is recorded with its reference (UTR).",
  twin: "This reference is already on another family's payment. Check it. If one transfer paid both families, fill the form again and tick the box that says so.",
  year: "Choose a year from the list.",
  other: "The payment could not be saved.",
};

/** The one payment form: the Fees page's window and the family's own page show the same one. `family` is a family, or "new" to choose one.
 *  `to` "family": saved from the family's page, and it answers there. `twin`: the reference was refused as another family's, so the form offers the box that says one transfer paid both. */
export function PayForm({ family, families, years, day, keep, to, twin, refused = false }: { family: string; families: Option[]; years: string[]; day: string; keep?: Partial<Record<(typeof KEPT)[number], string>>; to?: "family"; twin?: boolean; refused?: boolean }) {
  return (
    <form action={recordPayment} className="grid gap-[var(--space-2)]">
      <KeepTyped name={`payment:${family}`} refused={refused} />
      {family === "new" ? (
        <label className="b-field">
          Family
          <select name="family" aria-label="Family" required>
            {families.map((f) => (
              <option key={f.id} value={f.id}>{f.name}</option>
            ))}
          </select>
        </label>
      ) : (
        <input type="hidden" name="family" value={family} />
      )}
      {to ? <input type="hidden" name="to" value={to} /> : null}
      {keep ? KEPT.map((k) => <input key={k} type="hidden" name={k} value={keep[k] ?? ""} />) : null}
      <label className="b-field">
        Amount (₹)
        <input name="amount" inputMode="decimal" required />
      </label>
      <label className="b-field">
        Paid on
        <input name="paid_on" type="date" defaultValue={day} required />
      </label>
      <label className="b-field">
        What it is for
        <select name="for_year" aria-label="What it is for" defaultValue="">
          {forOptions(years).map(([v, words]) => (
            <option key={v} value={v}>{words}</option>
          ))}
        </select>
      </label>
      <fieldset className="flex flex-wrap items-center gap-[var(--space-3)]">
        <legend className={MUTED}>Mode</legend>
        {(["transfer", "cheque", "cash"] as const).map((r) => (
          <label key={r} className="flex items-center gap-[var(--space-1)]">
            <input type="radio" name="route" value={r} defaultChecked={r === "transfer"} />
            {r[0].toUpperCase() + r.slice(1)}
          </label>
        ))}
      </fieldset>
      <label className="b-field">
        Reference (UTR, cheque or receipt no.)
        <input name="reference" />
      </label>
      {twin ? (
        <label className="flex items-center gap-[var(--space-2)]">
          <input type="checkbox" name="shared" value="1" />
          One transfer paid both families
        </label>
      ) : null}
      <label className="b-field">
        Bank (optional)
        <input name="bank" />
      </label>
      <div>
        <ActionButton kind="pay" primary>Save payment</ActionButton>
      </div>
      <p className={MUTED}>School fees, transport, and daycare and clubs each get their own receipt. Saved payments can&apos;t be edited. A mistake is reversed with a correcting entry.</p>
    </form>
  );
}
