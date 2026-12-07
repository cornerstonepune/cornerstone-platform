import Link from "@/components/link";
import { DetailPanel } from "@/components/detail-panel";
import { Notice } from "@/components/parts";
import { StatusChip, type State } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { rupees } from "@/lib/money-format";
import { recordPayment } from "./actions";
import { dmy, type Option, type Recorded, type Year } from "./data";
import { oneAccount } from "./[family]/data";

const WHY: Record<string, string> = {
  family: "Choose the family.",
  amount: "The amount must be more than 0.",
  date: "The date is not a date.",
  route: "Choose transfer, cheque or cash.",
  cheque: "A cheque is recorded with its number.",
  cash: "Cash is recorded with its receipt number.",
  other: "The payment could not be saved.",
};
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

type Keep = { q?: string; status?: string; year?: string };

/** The family's drawer (SO-fee-desk v2): the payment form first, then its instalments and payments. `id` is a family, or "new" to choose one. */
export async function FeeDrawer({ id, plan, families, actor, keep, closeHref, day, refused, done }: {
  id: string; plan: Year; families: Option[]; actor: string; keep: Keep; closeHref: string; day: string; refused?: string; done: Recorded | null;
}) {
  const a = id === "new" ? null : await oneAccount(id, actor, plan.label);
  if (id !== "new" && !a) return null;
  const name = families.find((f) => f.id === id)?.name ?? "";
  const kids = [...new Set(a?.charges.flatMap((c) => (c.child ? [c.grade ? `${c.child} (${c.grade})` : c.child] : [])))];
  let cum = 0;
  const steps = a
    ? [...Map.groupBy(a.charges, (c) => c.dueOn)].map(([on, g]) => {
        cum += g.reduce((t, c) => t + c.amount, 0);
        const left = days(a.today, on);
        const state: [State, string] = cum <= a.paid ? ["feePaid", "Paid"] : left <= 0 ? ["feeOverdue", "Overdue"] : left <= plan.soon ? ["feeSoon", `Due in ${left} day${left === 1 ? "" : "s"}`] : ["notYet", "Not yet due"];
        return { on, label: [...new Set(g.map((c) => c.label))].join(", "), amount: g.reduce((t, c) => t + c.amount, 0), state };
      })
    : [];
  const form = (
    <>
      {refused ? <Notice tone="terracotta" alert>{WHY[refused] ?? WHY.other} Nothing was recorded.</Notice> : null}
      {done ? <Notice tone="neem">{rupees(done.amount)} recorded for the {done.last ?? "unnamed"} family. Balance now {rupees(done.balance)}.</Notice> : null}
      {a ? (
        <dl className="mb-[var(--space-3)] flex gap-[var(--space-4)]">
          {([["Owed", a.owed], ["Paid", a.paid], ["Balance", a.balance]] as const).map(([k, v]) => (
            <div key={k}>
              <dt className={MUTED}>{k}</dt>
              <dd className="num">{rupees(v)}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <section aria-label="Record a payment">
        <form action={recordPayment} className="grid gap-[var(--space-2)]">
          {id === "new" ? (
            <label className="grid gap-[var(--space-0)]">
              Family
              <select name="family" aria-label="Family" required className="b-field">
                {families.map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
            </label>
          ) : (
            <input type="hidden" name="family" value={id} />
          )}
          {(["q", "status", "year"] as const).map((k) => <input key={k} type="hidden" name={k} value={keep[k] ?? ""} />)}
          <label className="grid gap-[var(--space-0)]">
            Amount (₹)
            <input name="amount" inputMode="decimal" required className="b-field" />
          </label>
          <label className="grid gap-[var(--space-0)]">
            Paid on
            <input name="paid_on" type="date" defaultValue={day} required className="b-field" />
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
          <label className="grid gap-[var(--space-0)]">
            Reference (UTR, cheque or receipt no.)
            <input name="reference" className="b-field" />
          </label>
          <label className="grid gap-[var(--space-0)]">
            Bank (optional)
            <input name="bank" className="b-field" />
          </label>
          <div>
            <Button type="submit" icon="confirm">Save payment</Button>
          </div>
          <p className={MUTED}>Saved payments can&apos;t be edited. A mistake is reversed with a correcting entry.</p>
        </form>
      </section>
    </>
  );
  const body = (
    <>
      {steps.length ? (
        <ul aria-label="Instalments" className="grid gap-[var(--space-2)]">
          {steps.map((s) => (
            <li key={s.on} className="flex flex-wrap items-center justify-between gap-[var(--space-2)]">
              <span>{s.label}<span className={`${MUTED} block`}>{dmy(s.on)}</span></span>
              <span className="num">{rupees(s.amount)}</span>
              <StatusChip state={s.state[0]} words={s.state[1]} />
            </li>
          ))}
        </ul>
      ) : null}
      {a?.payments.length ? (
        <ul aria-label="Payments" className="mt-[var(--space-3)] grid gap-[var(--space-2)]">
          {a.payments.map((p) => (
            <li key={p.id} className="flex flex-wrap justify-between gap-[var(--space-2)]">
              <span>{dmy(p.paidOn)} · {p.route}{p.reference ? ` · ${p.reference}` : ""}</span>
              <span className="num">{rupees(p.amount)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
  return (
    <DetailPanel
      summary={{ title: "", stats: [] }}
      open={{
        key: `family:${id}`,
        kind: "child",
        title: a ? `${a.last || "Unnamed"} family` : "Record a payment",
        line: a ? [kids.join(", "), name].filter(Boolean).join(" · ") : undefined,
        closeHref,
        lead: form,
        actions: a ? <Link href={`/fees/${id}`}>Open the full account</Link> : undefined,
        tabs: a ? [{ key: "account", label: "Account", body }] : [],
      }}
    />
  );
}
