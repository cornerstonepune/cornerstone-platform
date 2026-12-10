import Link from "@/components/link";
import { type Fixed, type Rules, day, DAYS } from "@/lib/timetable-rules";
import { changeRule } from "./actions";
import { name, type Row } from "./rows";

// The Rules page's forms: a row's edit (opened under it), each fixed slot's own Save and Release, and the add form of the view's kind.
export type Kind = "period" | "fixed" | "block" | "limit" | "history";

function Hidden({ rule, rules, action = "set", id }: { rule: string; rules: Rules; action?: string; id?: string }) {
  return (
    <>
      <input type="hidden" name="class_id" value={rules.class.id} />
      <input type="hidden" name="rule" value={rule} />
      <input type="hidden" name="action" value={action} />
      {id ? <input type="hidden" name="id" value={id} /> : null}
    </>
  );
}

const Remove = ({ rule, rules, id, word }: { rule: string; rules: Rules; id: string; word: string }) => (
  <form action={changeRule}>
    <Hidden rule={rule} rules={rules} action="remove" id={id} />
    <button className="btn tertiary">{word}</button>
  </form>
);

/** What opens under a row when its Edit was chosen: the row's own fields with Save, and Cancel to close it. */
export function EditRow({ row, rules, back }: { row: Row; rules: Rules; back: string }) {
  const cancel = (
    <Link href={back} className="btn secondary">
      Cancel
    </Link>
  );
  if (row.rule === "period") {
    const p = rules.periods.find((x) => x.id === row.id)!;
    return (
      <form action={changeRule} className="tt-row" aria-label={`Edit period ${p.label}`}>
        <Hidden rule="period" rules={rules} id={p.id} />
        <label>
          Name
          <input name="label" defaultValue={p.label} required />
        </label>
        <label>
          Starts
          <input type="time" name="starts_at" defaultValue={p.starts_at} required />
        </label>
        <label>
          Ends
          <input type="time" name="ends_at" defaultValue={p.ends_at ?? ""} />
        </label>
        <button className="btn secondary">Save</button>
        {cancel}
      </form>
    );
  }
  if (row.rule === "limit") {
    const l = rules.limits.find((x) => x.id === row.id)!;
    return (
      <div className="tt-row">
        <form action={changeRule} className="tt-row" aria-label={`Edit the limit on ${name(l.subject_code)}`}>
          <Hidden rule="limit" rules={rules} />
          <input type="hidden" name="subject_code" value={l.subject_code} />
          <label>
            Per
            <select name="span" defaultValue={l.span}>
              {l.span === "day" ? <option value="day">Day</option> : null}
              <option value="week">Week</option>
              <option value="fortnight">Fortnight</option>
            </select>
          </label>
          <label>
            Fewest
            <input type="number" name="fewest" min={0} defaultValue={l.fewest ?? ""} />
          </label>
          <label>
            Most
            <input type="number" name="most" min={0} defaultValue={l.most ?? ""} />
          </label>
          <button className="btn secondary">Save</button>
        </form>
        <Remove rule="limit" rules={rules} id={l.id} word="Remove this limit" />
        {cancel}
      </div>
    );
  }
  if (row.rule === "fixed") {
    return (
      <div className="grid gap-[var(--space-2)]">
        {(row.slots ?? rules.fixed.filter((x) => x.id === row.id)).map((f) => (
          <FixedEdit key={f.id} f={f} rules={rules} />
        ))}
        {cancel}
      </div>
    );
  }
  return (
    <div className="tt-row">
      <p className="tt-note">To change a blocked day, remove it and block the new day below.</p>
      <Remove rule="block" rules={rules} id={row.id} word="Remove this block" />
      {cancel}
    </div>
  );
}

/** One fixed slot of a row: its day, what is fixed in it (Save), and Release. */
function FixedEdit({ f, rules }: { f: Fixed; rules: Rules }) {
  return (
    <div className="tt-row">
      <span className="tt-note">
        Week {f.week}, {day(f.weekday)}
      </span>
      <form action={changeRule} className="tt-row" aria-label={`Edit the fixed slot ${f.label}`}>
        <Hidden rule="fixed" rules={rules} />
        <input type="hidden" name="week_code" value={f.week} />
        <input type="hidden" name="weekday" value={f.weekday} />
        <input type="hidden" name="period_id" value={f.period_id} />
        <label>
          What is fixed
          <input name="text" defaultValue={f.text} required />
        </label>
        <button className="btn secondary">Save</button>
      </form>
      <Remove rule="fixed" rules={rules} id={f.id} word="Release this slot" />
    </div>
  );
}

/** The add form of the view's own kind, under its table: block a day, set a limit, or pin a slot (no fold of every form at once). */
export function AddRule({ rules, kind }: { rules: Rules; kind: Kind }) {
  if (kind === "block")
    return (
      <form action={changeRule} className="tt-row" aria-label="Block a day" id="new-rule">
        <Hidden rule="block" rules={rules} />
        <label>
          Date
          <input type="date" name="on_date" />
        </label>
        <label>
          Or weekday
          <select name="weekday" defaultValue="">
            <option value="">None</option>
            {DAYS.slice(1).map((d, i) => (
              <option key={d} value={i + 1}>
                {d}
              </option>
            ))}
          </select>
        </label>
        <label>
          Week
          <select name="week_code" defaultValue="">
            <option value="">Both</option>
            <option value="A">A</option>
            <option value="B">B</option>
          </select>
        </label>
        <label>
          Period
          <select name="period_id" defaultValue="">
            <option value="">Whole day</option>
            {rules.periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.starts_at} {p.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Reason
          <input name="reason" required />
        </label>
        <button className="btn secondary">Block</button>
      </form>
    );
  if (kind === "limit")
    return (
      <form action={changeRule} className="tt-row" aria-label="Set a limit" id="new-rule">
        <Hidden rule="limit" rules={rules} />
        <label>
          Subject
          <select name="subject_code" required>
            {rules.subjects.map((s) => (
              <option key={s.code} value={s.code}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Per
          <select name="span">
            <option value="week">Week</option>
            <option value="fortnight">Fortnight</option>
          </select>
        </label>
        <label>
          Fewest
          <input type="number" name="fewest" min={0} />
        </label>
        <label>
          Most
          <input type="number" name="most" min={0} />
        </label>
        <button className="btn secondary">Save limit</button>
      </form>
    );
  if (kind === "fixed")
    return (
      <form action={changeRule} className="tt-row" aria-label="Pin a slot" id="new-rule">
        <Hidden rule="fixed" rules={rules} />
        <label>
          Week
          <select name="week_code">
            <option>A</option>
            <option>B</option>
          </select>
        </label>
        <label>
          Weekday
          <select name="weekday">
            {DAYS.slice(1).map((d, i) => (
              <option key={d} value={i + 1}>
                {d}
              </option>
            ))}
          </select>
        </label>
        <label>
          Period
          <select name="period_id">
            {rules.periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.starts_at} {p.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          What is fixed
          <input name="text" required />
        </label>
        <button className="btn secondary">Pin</button>
      </form>
    );
  return null;
}

