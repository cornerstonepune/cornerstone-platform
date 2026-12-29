import { DAY_MONTH, dashed } from "@/lib/week";
import { type Block, type Edit, type Fixed, type Limit, type Rules, blockWhen, standing } from "@/lib/timetable-rules";

// The rows of the Rules page (ADR 0213 P6): each kind of rule as table rows, fixed slots grouped by period and what is fixed, and who
// last changed each one, read from the history.
export const name = (code: string) => code.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
export const when = (iso: string, zone: string) =>
  new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: zone,
  }).replace(DAY_MONTH, dashed);

export function said(e: Edit): string {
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

export type Row = {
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
export function lastChanges(rules: Rules, zone: string): Map<string, string> {
  const latest = new Map<string, Edit>();
  for (const e of rules.history) {
    const id = String((e.after ?? e.before ?? {}).id ?? "");
    if (id && (!latest.has(id) || e.at > latest.get(id)!.at)) latest.set(id, e);
  }
  return new Map([...latest].map(([id, e]) => [id, `${e.who} · ${when(e.at, zone)}`]));
}

export function rowsOf(rules: Rules, by: Map<string, string>) {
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

