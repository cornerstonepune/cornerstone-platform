"use client";
// A date field that shows its day as soon as it is changed (screen audit 17 Dec: a Day picker plus a separate "Show" button is two steps for one
// choice). It submits the GET form it sits in; with scripts off, Enter in the field still submits.
// Typing a year digit by digit passes through 0002, 0020, 0202 (each a valid date): only a year from 2000 on submits, so a keyboard user
// lands on the day they typed, not on the first digit (WCAG 3.2.2).
const SANE = /^2\d{3}-\d{2}-\d{2}$/;

export function DayPick({
  id,
  name,
  value,
  max,
  label,
}: {
  id: string;
  name: string;
  value: string;
  max?: string;
  label: string;
}) {
  return (
    <div className="b-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        name={name}
        type="date"
        max={max}
        defaultValue={value}
        className="input"
        onChange={(e) =>
          SANE.test(e.currentTarget.value) &&
          e.currentTarget.form?.requestSubmit()
        }
      />
    </div>
  );
}
