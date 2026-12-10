import { Card } from "@/components/cards";
import { Screen } from "@/components/app-frame";
import Link from "@/components/link";
import { DataTable } from "@/components/data-table";
import { FilterBar } from "@/components/filter-bar";
import type { Column } from "@/lib/ux-rules";
import { requireStaff } from "@/lib/auth";
import { EngineDown } from "@/lib/engine";
import { schoolZone } from "@/lib/school-clock";
import { type Block, type Edit, type Fixed, type Limit, type Rules, blockWhen, day, DAYS, rulesOf, standing } from "@/lib/timetable-rules";
import { changeRule } from "./actions";
import "../timetable.css";
import { TtEmpty } from "../tt-error";
import { needRight } from "@/lib/rights";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

const name = (code: string) => code.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const when = (iso: string, zone: string) =>
  new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: zone,
  });

function said(e: Edit): string {
  const a = (e.after ?? e.before ?? {}) as Record<string, unknown>;
  const verb = e.action === "remove" ? "removed" : e.before ? "changed" : "added";
  const what = {
    period: `period ${a.label ?? ""}`,
    block: `a block (${a.reason ?? ""})`,
    limit: `a limit on ${name(String(a.subject_code ?? ""))}`,
    fixed: `a fixed slot (${a.text ?? ""})`,
  }[e.rule];
  return `${e.who} ${verb} ${what}`;
}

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

type Row = {
  id: string;
  rule: "period" | "fixed" | "block" | "limit";
  name: string;
  value: string;
  by: string;
  slots?: Fixed[];
};

const SHORT = ["", "Mon", "Tue", "Wed", "Thu", "Fri"];
/** The days of one fixed slot's rows in a few words: "Mon to Fri, both weeks", "Week A: Mon, Wed". */
function slotDays(slots: readonly Fixed[]): string {
  const days = (w: "A" | "B") => [...new Set(slots.filter((f) => f.week === w).map((f) => f.weekday))].sort((x, y) => x - y);
  const words = (d: number[]) => (d.length === 5 ? "Mon to Fri" : d.map((n) => SHORT[n]).join(", "));
  const a = days("A"),
    b = days("B");
  if (a.join() === b.join()) return `${words(a)}, both weeks`;
  return [a.length ? `Week A: ${words(a)}` : "", b.length ? `Week B: ${words(b)}` : ""].filter(Boolean).join(" · ");
}

const limitWords = (l: Limit) =>
  l.fewest !== null && l.most !== null
    ? `${l.fewest} to ${l.most} a ${l.span}`
    : l.fewest !== null
      ? `at least ${l.fewest} a ${l.span}`
      : l.most !== null
        ? `at most ${l.most} a ${l.span}`
        : `no limit a ${l.span}`;

/** Who last changed each rule row and when: the newest edit that names it, read from the history. */
function lastChanges(rules: Rules, zone: string): Map<string, string> {
  const latest = new Map<string, Edit>();
  for (const e of rules.history) {
    const id = String((e.after ?? e.before ?? {}).id ?? "");
    if (id && (!latest.has(id) || e.at > latest.get(id)!.at)) latest.set(id, e);
  }
  return new Map([...latest].map(([id, e]) => [id, `${e.who} · ${when(e.at, zone)}`]));
}

function rowsOf(rules: Rules, by: Map<string, string>) {
  const who = (id: string) => by.get(id) ?? "–";
  return {
    period: [
      ...rules.periods.map(
        (p): Row => ({
          id: p.id,
          rule: "period",
          name: p.label,
          value: `${p.starts_at} to ${p.ends_at ?? "–"}${p.fixed ? " · fixed" : ""}`,
          by: who(p.id),
        }),
      ),
    ],
    // one row per period and what is fixed in it, its days in a few words: the school's frame pins the same thing every day of both weeks
    fixed: [...Map.groupBy(rules.fixed, (f: Fixed) => `${f.period_id}|${f.text}`).values()].map((slots): Row => {
      const f = slots[0];
      const last = slots
        .map((x) => by.get(x.id))
        .filter(Boolean)
        .sort()
        .at(-1);
      return {
        id: f.id,
        rule: "fixed",
        name: f.text === f.label ? f.label : `${f.label}: ${f.text}`,
        value: slotDays(slots),
        by: last ?? "–",
        slots,
      };
    }),
    block: rules.blocks.map(
      (b: Block): Row => ({
        id: b.id,
        rule: "block",
        name: b.reason,
        value: `${blockWhen(b)}, ${b.period ?? "all day"}`,
        by: who(b.id),
      }),
    ),
    limit: rules.limits.map((l: Limit): Row => {
      const s = standing(l, rules.placed);
      const subject = l.subject_code === rules.any_subject ? "Any one subject" : name(l.subject_code);
      // a day's limit is counted day by day by the checker (the Build page says where it is over); a week's or a fortnight's is counted here
      const value =
        l.span === "day"
          ? `${limitWords(l)}${l.level === "try" ? " · try to" : ""}`
          : `${limitWords(l)} · ${s.now} placed, ${s.state === "within" ? "within" : s.state}`;
      return { id: l.id, rule: "limit", name: subject, value, by: who(l.id) };
    }),
  };
}

/** What opens under a row when its Edit was chosen: the row's own fields with Save, and Cancel to close it. */
function EditRow({ row, rules, back }: { row: Row; rules: Rules; back: string }) {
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
function AddRule({ rules, kind }: { rules: Rules; kind: Kind }) {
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

type Kind = "period" | "fixed" | "block" | "limit" | "history";
const KINDS: { value: Kind; label: string; heading: string; empty: string }[] = [
  {
    value: "period",
    label: "Period times",
    heading: "Period times",
    empty: "No period times yet.",
  },
  {
    value: "fixed",
    label: "Fixed slots",
    heading: "Fixed slots",
    empty: "Nothing is fixed. Pin a slot to keep a period for one thing, on chosen days.",
  },
  {
    value: "block",
    label: "Blocked days",
    heading: "Blocked days",
    empty: "Nothing is blocked. Block a day when school is off, or a period that must stay free.",
  },
  {
    value: "limit",
    label: "Subject limits",
    heading: "Subject limits",
    empty: "No limits yet. Set the most periods of a subject, the fewest, or both.",
  },
  {
    value: "history",
    label: "History of edits",
    heading: "History of edits",
    empty: "No rule has been changed yet.",
  },
];
// the newest edits first; the rest one tap away, so the page stays short (P6)
const HISTORY_CAP = 10;

export default async function RulesPage({ searchParams }: Props) {
  await needRight("timetable");
  const me = await requireStaff();
  const q = await searchParams;
  const zone = await schoolZone();
  // one table per view (ADR 0213 P6): the kinds are tags with their counts over it
  const kind: Kind = q.kind === "fixed" || q.kind === "block" || q.kind === "limit" || q.kind === "history" ? q.kind : "period";
  let rules: Rules | null = null;
  let down: string | null = null;
  try {
    rules = await rulesOf(me.email, q.class || undefined);
  } catch (e) {
    if (!(e instanceof EngineDown)) throw e;
    down = e.message;
  }
  const grouped = rules ? rowsOf(rules, lastChanges(rules, zone)) : null;
  const total = rules ? rules.periods.length + rules.fixed.length + rules.blocks.length + rules.limits.length : 0;
  const here = (extra: Record<string, string | undefined> = {}) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({
      class: rules?.class.id,
      kind,
      ...extra,
    }))
      if (v) p.set(k, v);
    return `/timetable/rules?${p}`;
  };
  const view = KINDS.find((k) => k.value === kind)!;
  const count = (k: Kind) => (!rules || !grouped ? 0 : k === "history" ? rules.history.length : grouped[k].length);
  const history = rules ? (q.all ? rules.history : rules.history.slice(0, HISTORY_CAP)) : [];
  return (
    <Screen
      stage={rules ? `${rules.class.grade} ${rules.class.section} · ${total} rules` : "Timetable"}
      title="Timetable rules"
      purpose="Period times, blocked days, fixed slots and subject limits, kept as rows with who changed them."
      action={
        <a href={kind === "history" || kind === "period" ? `${here({ kind: "block" })}#new-rule` : "#new-rule"} className="btn" data-ux="action">
          Add a rule
        </a>
      }
      next={{
        href: "/timetable?view=fortnight&tab=draft&show=draft",
        label: "Draft from the rules",
      }}
    >
      <Card className="tt">
        {down ? (
          <p className="tt-chip late" role="alert">
            {down}
          </p>
        ) : null}
        {q.error ? (
          <p className="tt-chip late" role="alert">
            {q.error}
          </p>
        ) : null}
        {q.saved ? (
          <p className="tt-chip done" role="status">
            Saved.
          </p>
        ) : null}
        {rules === null || grouped === null ? (
          !down && <TtEmpty>No class has a timetable yet. Rules appear here once the school&apos;s timetable is loaded.</TtEmpty>
        ) : (
          <>
            <FilterBar
              action="/timetable/rules"
              segments={{
                name: "kind",
                label: "Kind of rule",
                value: kind,
                options: KINDS.map((k) => ({
                  value: k.value,
                  label: k.label,
                  count: count(k.value),
                })),
              }}
              filters={[
                {
                  name: "class",
                  label: "Class",
                  value: rules.class.id,
                  required: true,
                  all: "",
                  options: rules.classes.map((c) => [c.id, `${c.grade} ${c.section}`] as const),
                },
              ]}
            />
            <section className="tt-block" aria-labelledby={`h-${kind}`} data-rules={kind}>
              <h2 id={`h-${kind}`} className="sr-only">
                {view.heading}
              </h2>
              {count(kind) === 0 ? (
                <TtEmpty>{view.empty}</TtEmpty>
              ) : kind === "history" ? (
                <DataTable
                  label={view.heading}
                  wide
                  columns={
                    [
                      {
                        key: "when",
                        label: "When",
                        width: "10rem",
                        value: (e: Edit) => when(e.at, zone),
                        cell: (e: Edit) => <span className="tt-note">{when(e.at, zone)}</span>,
                      },
                      {
                        key: "what",
                        label: "Change",
                        value: (e: Edit) => said(e),
                      },
                    ] satisfies Column<Edit>[]
                  }
                  rows={history}
                  rowKey={(e) => e.id}
                  limit={history.length}
                  extras={{ attrs: () => ({ "data-edit": "" }) }}
                />
              ) : (
                <DataTable
                  label={view.heading}
                  wide
                  columns={
                    [
                      { key: "rule", label: "Rule", value: (r: Row) => r.name },
                      {
                        key: "value",
                        label: "Value",
                        width: "16rem",
                        value: (r: Row) => r.value,
                      },
                      {
                        key: "by",
                        label: "Changed by, when",
                        width: "15rem",
                        value: (r: Row) => r.by,
                      },
                      {
                        key: "edit",
                        label: "Edit",
                        value: () => "Edit",
                        width: "6rem",
                        cell: (r: Row) => (
                          <Link href={`${here({ edit: r.id })}#row-${r.id}`} className="btn secondary">
                            Edit
                          </Link>
                        ),
                      },
                    ] satisfies Column<Row>[]
                  }
                  rows={grouped[kind]}
                  rowKey={(r) => r.id}
                  limit={grouped[kind].length}
                  extras={{
                    attrs: (r) => ({ id: `row-${r.id}`, "data-rule": r.rule }),
                    expand: (r) => (q.edit === r.id ? <EditRow row={r} rules={rules!} back={here()} /> : null),
                  }}
                />
              )}
              {kind === "history" && !q.all && rules.history.length > HISTORY_CAP ? (
                <Link href={here({ all: "1" })} className="btn secondary self-start">
                  Show all {rules.history.length}
                </Link>
              ) : null}
            </section>
            {kind === "history" ? null : (
              <p className="tt-note">Edit opens the row&rsquo;s fields with Save and Cancel; Save keeps who changed it and when, under History of edits.</p>
            )}
            <AddRule rules={rules} kind={kind} />
          </>
        )}
      </Card>
    </Screen>
  );
}
