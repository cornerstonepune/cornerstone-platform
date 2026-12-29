"use client";
import { useState } from "react";
import { bookCare } from "./actions";

type Range = { from: string; to: string };
export type WeekSlot = { weekday: number; starts_at: string; ends_at: string };
type Props = {
  month: string;
  child: string;
  monthName: string;
  campuses: { id: string; name: string }[];
  campusId: string | null;
  slots: WeekSlot[];
  step: number;
  opensAt: string;
  closesAt: string;
  rate: number | null;
  /** the school's full-day discount (config care.full_day_discount), 0 when it has none */
  fullDayPercent: number;
  /** "<first> is over 3: ₹2,000 a month per daily hour. A flat monthly fee: holidays do not change it." or the birthday sentence */
  rateWords: string;
  live: boolean;
  last: { name: string; campusId: string | null; slots: WeekSlot[] } | null;
};

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const weekOf = (slots: WeekSlot[]): Range[][] =>
  DAYS.map((_, i) => {
    const day = slots.filter((s) => s.weekday === i + 1).map((s) => ({ from: s.starts_at, to: s.ends_at }));
    return day.length ? day : [{ from: "", to: "" }];
  });
/** at most one decimal: 3.6, 3 */
const say = (n: number) => String(Math.round(n * 10) / 10);

/** up to two decimals, so the fee's factor reads true: 3.55, 3.6 */
const ord = (n: number) => `${n + 1}${["th", "st", "nd", "rd"][n + 1] ?? "th"}`;
const say2 = (n: number) => String(Math.round(n * 100) / 100);

/** The week of SO-care frame 4: campus, Monday to Friday, the hours and the fee as typed, Book / Cancel. */
export function CareWeek(p: Props) {
  // a campus daycare no longer runs at (ADR 0280) is never the choice, from the booking or from "Same as"
  const offered = (id: string | null) => (p.campuses.length === 1 ? p.campuses[0].id : p.campuses.some((c) => c.id === id) ? id! : "");
  const [campus, setCampus] = useState(offered(p.campusId));
  const [week, setWeek] = useState(() => weekOf(p.slots));
  const set = (d: number, n: number, key: keyof Range, value: string) =>
    setWeek(week.map((day, i) => (i === d ? day.map((r, j) => (j === n ? { ...r, [key]: value } : r)) : day)));

  const weekly = week.flat().reduce((sum, r) => (r.from && r.to && minutes(r.to) > minutes(r.from) ? sum + (minutes(r.to) - minutes(r.from)) / 60 : sum), 0);
  const daily = weekly / 5;
  // a full day: one range from opening to closing on each weekday (the database prices it the same way)
  const fullDay = week.every((day) => day.length === 1 && day[0].from === p.opensAt && day[0].to === p.closesAt);
  const off = fullDay ? p.fullDayPercent : 0;

  return (
    <form data-block="Form" className="b-form" action={bookCare}>
      <input type="hidden" name="month" value={p.month} />
      <input type="hidden" name="child" value={p.child} />
      <fieldset className="b-chips">
        <legend>Campus</legend>
        {p.campuses.length === 1 ? (
          <p>
            <input type="hidden" name="campus" value={campus} />
            {p.campuses[0].name}
          </p>
        ) : p.campuses.map((c) => (
          <label key={c.id} className="b-chip-radio">
            <input type="radio" name="campus" value={c.id} required checked={campus === c.id} onChange={() => setCampus(c.id)} /> {c.name}
          </label>
        ))}
      </fieldset>
      <div className="flex gap-2">
        {p.last ? (
          <button
            type="button"
            className="b-btn"
            onClick={() => {
              setWeek(weekOf(p.last!.slots));
              setCampus(offered(p.last!.campusId));
            }}
          >
            Same as {p.last.name}
          </button>
        ) : null}
        <button type="button" className="b-btn" onClick={() => setWeek(weekOf([]))}>
          Clear the hours
        </button>
      </div>
      {week.map((day, d) => (
        <div key={DAYS[d]} role="group" aria-label={DAYS[d]} className="b-dayrow">
          <span className="b-dayname">{DAYS[d]}</span>
          <div className="b-dayrow-times">
            {day.map((r, n) => (
              <div key={n} className="b-field b-range">
                <label htmlFor={`f-from-${d}-${n}`} className="sr-only">{`${DAYS[d]} from${n ? `, ${ord(n)}` : ""}`}</label>
                <input id={`f-from-${d}-${n}`} name={`from-${d + 1}-${n + 1}`} type="time" step={p.step * 60} min={p.opensAt} max={p.closesAt} value={r.from} onChange={(e) => set(d, n, "from", e.target.value)} />
                <span aria-hidden>–</span>
                <label htmlFor={`f-to-${d}-${n}`} className="sr-only">{`${DAYS[d]} to${n ? `, ${ord(n)}` : ""}`}</label>
                <input id={`f-to-${d}-${n}`} name={`to-${d + 1}-${n + 1}`} type="time" step={p.step * 60} min={p.opensAt} max={p.closesAt} value={r.to} onChange={(e) => set(d, n, "to", e.target.value)} />
              </div>
            ))}
            {day.length < 2 ? (
              <button type="button" className="b-btn b-btn-text b-more-time" onClick={() => setWeek(week.map((x, i) => (i === d ? [...x, { from: "", to: "" }] : x)))}>
                + Add another time<span className="sr-only"> to a day</span>
              </button>
            ) : null}
          </div>
        </div>
      ))}
      {weekly > 0 ? (
        <div className="b-sum">
          <p>
            {say(daily)} hours a day · {say(weekly)} hours a week
          </p>
          {p.rate !== null ? (
            <p>
              ₹{Math.round(((Math.round(daily * 100) / 100) * p.rate * (100 - off)) / 100).toLocaleString("en-IN")} = {say2(daily)} × ₹{p.rate.toLocaleString("en-IN")}
              {off ? ` less ${off}% for a full day` : ""}
            </p>
          ) : null}
        </div>
      ) : null}
      <p className="text-[length:var(--text-label)] text-[var(--ink-muted)]">{p.rateWords}</p>
      <div className="flex gap-2">
        <button type="submit" className="b-btn b-btn-main" data-press data-main="">
          Book {p.monthName}
        </button>
        {p.live ? (
          <button type="submit" name="cancel" value="1" className="b-btn b-btn-text" data-press>
            Cancel {p.monthName}
          </button>
        ) : null}
      </div>
    </form>
  );
}
