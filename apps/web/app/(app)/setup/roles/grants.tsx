"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { endRole, giveRole } from "./actions";

// Giving and ending a school-wide role from the people side (a person's panel) or the role side (a role's holders): the same two server actions
// (`role_give`, `role_end`), which refuse in plain words. The reason box is optional here; the database says when a sensitive right needs it.

export type Chip = { staff: string; role: string; text: string; end: boolean; note?: string };
export type Choice = { value: string; label: string; why?: boolean };
const FIELD = "min-h-[var(--tap)] rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] px-[var(--space-2)] text-[var(--ink)]";
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";

/** `chips` are the people or roles held now (with an end control where a grant can be ended); `choices` what can be added. `fixed` names the one side that does not change: the person (add a role) or the role (add a person). */
export function Grants({ chips, choices, fixed, addLabel, pick }: { chips: Chip[]; choices: Choice[]; fixed: { staff: string } | { role: string }; addLabel: string; pick: string }) {
  const [ending, setEnding] = useState<string | null>(null);
  const [chosen, setChosen] = useState("");
  const [reason, setReason] = useState("");
  const [endWhy, setEndWhy] = useState("");
  const [said, setSaid] = useState<{ ok: boolean; words: string } | null>(null);
  const [busy, go] = useTransition();
  const key = (c: Chip) => `${c.staff}:${c.role}`;
  const run = (what: "give" | "end", staff: string, role: string) =>
    go(async () => {
      const done = await (what === "give" ? giveRole : endRole)({ staff, role, reason: what === "end" ? endWhy : reason });
      setSaid({ ok: done?.ok ?? false, words: done?.said ?? "" });
      if (done?.ok) {
        setEnding(null);
        setChosen("");
        setReason("");
        setEndWhy("");
      }
    });
  const option = choices.find((c) => c.value === chosen);
  return (
    <div className="grid gap-[var(--space-2)]" data-grants>
      {chips.length ? (
        <ul className="flex flex-wrap gap-[var(--space-2)]">
          {chips.map((c) => (
            <li key={key(c)} className="grid gap-[var(--space-1)]">
              <span className="flex flex-wrap items-center gap-[var(--space-1)]">
                <span className="b-gchip" data-chip={c.role}>
                  <span>{c.text}</span>
                </span>
                {c.note ? <span className={MUTED}>{c.note}</span> : null}
                {c.end ? (
                  <Button type="button" variant="ghost" size="sm" aria-label={`End this role: ${c.text}`} onClick={() => (setEnding(ending === key(c) ? null : key(c)), setSaid(null))}>
                    End this role
                  </Button>
                ) : null}
              </span>
              {ending === key(c) ? (
                <span className="flex flex-wrap items-end gap-[var(--space-2)]">
                  <label className="grid gap-[var(--space-1)]">
                    <span className={MUTED}>Why (optional)</span>
                    <input value={endWhy} onChange={(e) => setEndWhy(e.target.value)} className={FIELD} />
                  </label>
                  <Button type="button" disabled={busy} onClick={() => run("end", c.staff, c.role)}>
                    End it
                  </Button>
                  <Button type="button" variant="outline" onClick={() => setEnding(null)}>
                    Cancel
                  </Button>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {choices.length ? (
        <details className="grid gap-[var(--space-2)]">
          <summary className="cursor-pointer font-semibold">{addLabel}</summary>
          <div className="mt-[var(--space-2)] flex flex-wrap items-end gap-[var(--space-2)]">
            <label className="grid gap-[var(--space-1)]">
              <span className={MUTED}>{pick}</span>
              <select value={chosen} onChange={(e) => (setChosen(e.target.value), setSaid(null))} className={FIELD}>
                <option value="">Choose…</option>
                {choices.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-[var(--space-1)]">
              <span className={MUTED}>{option?.why ? "Why (needed: this role holds a sensitive right)" : "Why (optional)"}</span>
              <input value={reason} onChange={(e) => setReason(e.target.value)} className={FIELD} />
            </label>
            <Button
              type="button"
              disabled={busy || !chosen}
              onClick={() => ("staff" in fixed ? run("give", fixed.staff, chosen) : run("give", chosen, fixed.role))}
            >
              Add
            </Button>
          </div>
        </details>
      ) : null}
      {said?.words ? <p role={said.ok ? "status" : "alert"}>{said.words}</p> : null}
    </div>
  );
}
