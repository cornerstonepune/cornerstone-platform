import type { ReactNode } from "react";

export type PickOption = { value: string; label: ReactNode; off?: boolean };

/** One of a few, side by side and all in sight (the kit's segmented control made of real radio buttons, so a form carries the choice and the
 *  arrow keys move it). More than about five choices, or long ones, are a select instead. `value` with `onPick` when the page follows the choice. */
export function PickOne({ name, label, options, value, start, onPick }: { name: string; label: string; options: readonly PickOption[]; value?: string; start?: string; onPick?: (value: string) => void }) {
  return (
    <fieldset className="b-field" data-block="PickOne">
      <legend>{label}</legend>
      <div className="b-seg" data-pick="">
        {options.map((o) => (
          <label key={o.value}>
            <input type="radio" name={name} value={o.value} disabled={o.off} required {...(onPick ? { checked: value === o.value, onChange: () => onPick(o.value) } : { defaultChecked: start === o.value })} />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
