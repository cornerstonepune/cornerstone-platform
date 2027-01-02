"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/dialog";
import { rs } from "@/lib/money-format";
import { monthWords } from "./words";

// The office's money dialogs (ADR 0272): fill in, review what will be charged, then confirm. Nothing is sent before Confirm
// (Nimish's rule: a money change is made in place, behind a confirm step, and logged).
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
const clean = (s: string) => s.replace(/[,\s₹]/g, "");
const isMoney = (s: string) => /^\d{1,8}(\.\d{1,2})?$/.test(clean(s)) && Number(clean(s)) > 0;

type Opt = { value: string; label: string };
type Field = { name: string; label: string; kind?: "text" | "money" | "date" | "month" | "select"; options?: Opt[]; value?: string; optional?: boolean; hint?: string };

/** One button, one dialog: the fields, then a review line the caller writes from the values, then Confirm. */
function Confirmed({ open: label, title, fields, hidden, action, review, primary }: {
  open: ReactNode; title: string; fields: Field[]; hidden: Record<string, string>; action: (f: FormData) => Promise<void>;
  review: (v: Record<string, string>) => ReactNode; primary?: boolean;
}) {
  const start = () => Object.fromEntries(fields.map((f) => [f.name, f.value ?? (f.kind === "select" ? f.options?.[0]?.value ?? "" : "")]));
  const [step, setStep] = useState<"idle" | "edit" | "review">("idle");
  const [v, setV] = useState<Record<string, string>>(start);
  const [said, setSaid] = useState("");
  const go = () => {
    const bad = fields.find((f) => !f.optional && !v[f.name]?.trim());
    if (bad) return setSaid(`Fill in ${bad.label.toLowerCase()}.`);
    const notMoney = fields.find((f) => f.kind === "money" && !isMoney(v[f.name] ?? ""));
    if (notMoney) return setSaid(`${notMoney.label} must be a number above 0.`);
    setSaid("");
    setStep("review");
  };
  const input = (f: Field) => {
    const common = { value: v[f.name] ?? "", onChange: (e: { target: { value: string } }) => setV({ ...v, [f.name]: e.target.value }), "aria-label": f.label };
    if (f.kind === "select") return <select {...common}>{f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
    return <input {...common} type={f.kind === "date" ? "date" : f.kind === "month" ? "month" : "text"} inputMode={f.kind === "money" ? "decimal" : undefined} />;
  };
  return (
    <>
      <Button type="button" variant={primary ? "default" : "outline"} size="sm" onClick={() => { setV(start()); setStep("edit"); }}>{label}</Button>
      <Dialog open={step !== "idle"} onClose={() => setStep("idle")} title={title}>
        <form action={action} className="grid gap-[var(--space-2)]">
          {Object.entries(hidden).map(([k, x]) => <input key={k} type="hidden" name={k} value={x} />)}
          {fields.map((f) => <input key={f.name} type="hidden" name={f.name} value={f.kind === "money" ? clean(v[f.name] ?? "") : v[f.name] ?? ""} />)}
          {step === "edit" ? (
            <>
              {fields.map((f) => (
                <label key={f.name} className="b-field">
                  {f.label}{f.optional ? " (optional)" : ""}
                  {input(f)}
                  {f.hint ? <span className={MUTED}>{f.hint}</span> : null}
                </label>
              ))}
              {said ? <p role="alert" className="text-[length:var(--text-label)] text-[var(--state-late)]">{said}</p> : null}
              <div className="flex flex-wrap gap-[var(--space-2)]">
                <Button type="button" onClick={go}>Review</Button>
                <Button type="button" variant="outline" onClick={() => setStep("idle")}>Cancel</Button>
              </div>
            </>
          ) : (
            <>
              <div className="grid gap-[var(--space-1)]">{review(v)}</div>
              <div className="flex flex-wrap gap-[var(--space-2)]">
                <Button type="submit">Confirm</Button>
                <Button type="button" variant="outline" onClick={() => setStep("edit")}>Back</Button>
              </div>
            </>
          )}
        </form>
      </Dialog>
    </>
  );
}

export type RouteOpt = { id: string; name: string; fee: number };

/** Put a child on a route from a month: the first month is charged at once, every later month by the 1st-of-month run. */
export function TransportDialog({ child, name, routes, current, month, from, action }: {
  child: string; name: string; routes: RouteOpt[]; current?: { route: string; stop: string } | null; month: string; from: string; action: (f: FormData) => Promise<void>;
}) {
  if (!routes.length) return <span className={MUTED}>Add a route on Fees › Transport first</span>;
  const opts = routes.map((r) => ({ value: r.id, label: `${r.name} · ${rs(r.fee)} a month` }));
  return (
    <Confirmed
      open={current ? "Change transport" : "Transport"}
      title={`Transport for ${name}`}
      hidden={{ child, from, join: "1" }}
      fields={[
        { name: "route", label: "Route", kind: "select", options: opts, value: routes.find((r) => r.name === current?.route)?.id },
        { name: "stop", label: "Pickup point", value: current?.stop, optional: true },
        { name: "month", label: "From month", kind: "month", value: month, hint: "A whole month is charged, whatever day the child starts." },
      ]}
      action={action}
      review={(v) => {
        const r = routes.find((x) => x.id === v.route);
        return (
          <>
            <p><strong>{name}</strong> on <strong>{r?.name}</strong> from <strong>{monthWords(v.month)}</strong>{v.stop ? ` · pickup ${v.stop}` : ""}.</p>
            <p><strong className="num">{rs(r?.fee ?? 0)}</strong> is charged for {monthWords(v.month)} now, due the last day of the month before; each later month is charged on the 1st of the month before.</p>
            {current && current.route !== r?.name ? <p className={MUTED}>{current.route} stops from {monthWords(v.month)}; its charges from then on are reversed.</p> : null}
          </>
        );
      }}
    />
  );
}

/** Stop a child's transport from a month: months already charged from it on are reversed, earlier months stay. */
export function StopTransport({ child, name, route, month, from, action }: { child: string; name: string; route: string; month: string; from: string; action: (f: FormData) => Promise<void> }) {
  return (
    <Confirmed
      open="Stop"
      title={`Stop transport for ${name}`}
      hidden={{ child, from, join: "0", route: "" }}
      fields={[{ name: "month", label: "First month without transport", kind: "month", value: month }]}
      action={action}
      review={(v) => <p><strong>{name}</strong> comes off <strong>{route}</strong> from <strong>{monthWords(v.month)}</strong>. Any charge for {monthWords(v.month)} or later is reversed.</p>}
    />
  );
}

// the kinds of line in the admission fee document (Fee Structure AY 2027-28): what the office adds, in the document's words
const KINDS: (Opt & { why?: boolean; off?: boolean; label?: string })[] = [
  { value: "registration", label: "Registration fee" },
  { value: "admission", label: "Admission fee (one-time, non-refundable)" },
  { value: "seat", label: "Seat booking advance" },
  { value: "annual_fee", label: "Annual fee (or the months left of it)" },
  { value: "late_fee", label: "Late payment fee", why: true },
  { value: "other", label: "Something else, by its own name" },
  { value: "referral", label: "Referral benefit (money off)", why: true, off: true },
  { value: "switching", label: "Switching benefit (money off)", why: true, off: true },
];

/** One line of the fee document added to a child's year. `benefits`: may this person take money off (fee_terms). */
export function AddCharge({ child, name, year, today, computed, benefits, from, action }: {
  child: string; name: string; year: string; today: string; computed: boolean; benefits: boolean; from: string; action: (f: FormData) => Promise<void>;
}) {
  // a year the school works out takes its fee from the rules: only the one-time fees and a late fee are added there
  const kinds = KINDS.filter((k) => (benefits || !k.off) && !(computed && (k.value === "seat" || k.value === "annual_fee")));
  return (
    <Confirmed
      open="Add a charge"
      title={`Add a charge for ${name} · ${year}`}
      hidden={{ child, year, from }}
      fields={[
        { name: "type", label: "What", kind: "select", options: kinds },
        { name: "amount", label: "Amount (₹)", kind: "money" },
        { name: "due_on", label: "Due on", kind: "date", value: today },
        { name: "label", label: "Words on the bill", optional: true, hint: "Empty: the name above. Something else always needs its own words, e.g. “Picnic, 20 January”." },
        { name: "note", label: "Why", optional: true, hint: "Needed for a late fee or a benefit." },
      ]}
      action={action}
      review={(v) => {
        const k = KINDS.find((x) => x.value === v.type);
        return (
          <>
            <p><strong>{v.label || k?.label}</strong> for <strong>{name}</strong>, {year}</p>
            <p><strong className="num">{k?.off ? "−" : ""}{rs(clean(v.amount))}</strong> due {v.due_on}{v.note ? ` · ${v.note}` : ""}</p>
            <p className={MUTED}>It shows on the family&apos;s fee page, the parent&apos;s page and the pay link at once. A mistake is reversed, never deleted.</p>
          </>
        );
      }}
    />
  );
}

/** A child placed in the office's year (2026-27), so a mid-year joiner has a grade and a joining date there. */
export function PlaceInYear({ child, name, year, grades, campuses, today, from, action }: {
  child: string; name: string; year: string; grades: Opt[]; campuses: Opt[]; today: string; from: string; action: (f: FormData) => Promise<void>;
}) {
  return (
    <Confirmed
      open={`Place in ${year}`}
      primary
      title={`Place ${name} in ${year}`}
      hidden={{ child, year, from }}
      fields={[
        { name: "grade", label: "Grade", kind: "select", options: grades },
        { name: "campus", label: "Campus", kind: "select", options: campuses },
        { name: "joined_on", label: "Joins on", kind: "date", value: today },
        { name: "note", label: "Why", hint: "E.g. “Admitted 21 Dec, joins K1 on 4 January”." },
      ]}
      action={action}
      review={(v) => (
        <>
          <p><strong>{name}</strong> in <strong>{grades.find((g) => g.value === v.grade)?.label}</strong> at {campuses.find((c) => c.value === v.campus)?.label} from {v.joined_on}, for {year}.</p>
          <p className={MUTED}>No fee is charged by this: add the year&apos;s lines (one-time fees, the months left of the annual fee) with Add a charge.</p>
        </>
      )}
    />
  );
}

/** Add a route, or change one: name, stops, fee a month, running or not. A new fee applies to months charged after it. */
export function RouteDialog({ route, from, action }: { route?: { id: string; name: string; stops: string; fee: number; active: boolean }; from: string; action: (f: FormData) => Promise<void> }) {
  return (
    <Confirmed
      open={route ? "Change" : "Add a route"}
      title={route ? `Change ${route.name}` : "Add a route"}
      hidden={{ id: route?.id ?? "", from }}
      fields={[
        { name: "name", label: "Route name", value: route?.name },
        { name: "stops", label: "Stops", value: route?.stops, optional: true, hint: "The areas or stops it serves, in order." },
        { name: "fee", label: "Fee a month (₹)", kind: "money", value: route ? String(route.fee) : "" },
        ...(route ? [{ name: "active", label: "Runs", kind: "select" as const, options: [{ value: "1", label: "Yes" }, { value: "0", label: "No: no new months charged" }], value: route.active ? "1" : "0" }] : []),
      ]}
      action={action}
      review={(v) => (
        <>
          <p><strong>{v.name}</strong> · <strong className="num">{rs(clean(v.fee))}</strong> a month{v.stops ? ` · ${v.stops}` : ""}</p>
          {route && Number(clean(v.fee)) !== route.fee ? <p className={MUTED}>The new fee applies to months charged from now on; months already charged keep {rs(route.fee)}.</p> : null}
        </>
      )}
    />
  );
}
