"use client";
// A date field that shows its day as soon as it is changed (screen audit 17 Dec: a Day picker plus a separate "Show" button is two steps for one
// choice). It submits the GET form it sits in; with scripts off, Enter in the field still submits.
export function DayPick({ id, name, value, max, label }: { id: string; name: string; value: string; max?: string; label: string }) {
  return (
    <div className="b-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} name={name} type="date" max={max} defaultValue={value} className="input" onChange={(e) => e.currentTarget.value && e.currentTarget.form?.requestSubmit()} />
    </div>
  );
}
