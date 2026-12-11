"use client";

import { useState, useTransition } from "react";
import { Card } from "@/components/cards";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/data-table";
import type { Column } from "@/lib/ux-rules";
import { groupLabel, GROUPS, mineFor, RAIL_GROUPS, railFor } from "@/lib/menu";
import type { RightRow } from "@/lib/rights";
import { saveRole } from "./actions";
import { Grants, type Chip, type Choice } from "./grants";
import { CHOICES, REACH_ORDER, REACH_WORDS, choiceValue, reachWith, rightWords, type ChoiceId, type Reach, type ReachMap } from "./words";

// One role as switches (ADR 0174, design/wireframes/SO-roles.html): its name, who holds it, a switch for each right (grouped as the menu is), the four
// "whose records" choices, the menu it makes, and a save bar. Nothing is written until Save; a sensitive right turned on asks why first. The switch is
// written here, with tokens only: the kit has none (components/frame/person.tsx's Acting as is a menu line, not a part).

type Role = { code: string; label: string; scope: string; group: string | null; rights: string[]; own: ReachMap; effective: ReachMap };
const SETUP_GROUP = { key: "setup", label: "School setup" };

const choicesOf = (reach: ReachMap) => Object.fromEntries(CHOICES.map((c) => [c.id, choiceValue(reach, c.id)])) as Record<ChoiceId, Reach>;

/** A right's switch: the On/Off pill in the right's row of the table (its label is the row's first cell, and the switch's name). */
function Switch({ right, on, toggle, locked }: { right: RightRow; on: boolean; toggle: () => void; locked?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={right.label}
      data-right={right.code}
      disabled={locked}
      onClick={toggle}
      className={`inline-flex min-h-[var(--space-6)] max-md:min-h-[var(--tap)] min-w-[var(--space-7)] cursor-pointer items-center justify-center rounded-[var(--radius-pill)] px-[var(--space-2)] font-semibold disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)] ${on ? "bg-[var(--action-soft)] text-[var(--action-soft-ink)]" : "bg-[var(--surface)] text-[var(--ink-muted)]"}`}
    >
      {on ? "On" : "Off"}
    </button>
  );
}

export function RoleEditor({ role, vocab, holders, addable, mine, ownerOnly }: { role: Role; vocab: RightRow[]; holders: Chip[]; addable: Choice[] | null; mine?: boolean; ownerOnly?: boolean }) {
  const [base, setBase] = useState({ label: role.label, rights: [...role.rights].sort(), own: role.own, reach: choicesOf(role.effective) });
  const [label, setLabel] = useState(role.label);
  const [rights, setRights] = useState<string[]>(base.rights);
  const [reach, setReach] = useState(base.reach);
  const [said, setSaid] = useState<{ ok: boolean; words: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [refusal, setRefusal] = useState("");
  const [busy, go] = useTransition();

  const sensitive = new Set(vocab.filter((r) => r.sensitive).map((r) => r.code));
  const now = vocab.filter((r) => rights.includes(r.code)).map((r) => r.code);
  const turnedOn = now.filter((c) => !base.rights.includes(c));
  // what each choice read before and after, so a choice moved off its group's value shows as a move
  const reachMoved = CHOICES.filter((c) => reach[c.id] !== base.reach[c.id]).map((c) => `${c.label}: ${REACH_WORDS[base.reach[c.id]]} → ${REACH_WORDS[reach[c.id]]}`);
  const changes = [...(label.trim() !== base.label ? [`Name: ${base.label} → ${label.trim()}`] : []), ...rightWords(vocab, base.rights, now), ...reachMoved];

  const flip = (code: string) => {
    setSaid(null);
    setRights((r) => (r.includes(code) ? r.filter((x) => x !== code) : [...r, code]));
  };
  const undo = () => {
    setLabel(base.label);
    setRights(base.rights);
    setReach(base.reach);
    setSaid(null);
    setAsking(false);
    setReason("");
    setRefusal("");
  };
  const write = (why: string) =>
    go(async () => {
      const done = await saveRole({ role: role.code, label, rights: now, reach: reachWith(base.own, base.reach, reach), reason: why });
      if (done?.ok) {
        setBase({ label: label.trim() || base.label, rights: now, own: reachWith(base.own, base.reach, reach), reach });
        setAsking(false);
        setReason("");
        setRefusal("");
      }
      setSaid(done ? { ok: done.ok, words: done.said } : null);
    });
  const save = () => (turnedOn.some((c) => sensitive.has(c)) ? (setAsking(true), setRefusal("")) : write(""));
  const allow = () => {
    if (!reason.trim()) return setRefusal("Turning on a sensitive right says why: write the reason, then Allow.");
    write(reason);
  };

  // the menu this role makes, as the rail and the person's menu show it (ADR 0216): the rail's groups, their own pages, School setup
  const job = { rights: now, teaches: true, office: true, keepsStore: true };
  const rail = railFor(job);
  const menuGroups = [
    ...RAIL_GROUPS.map((g) => ({ key: g.key, label: g.label, lines: rail.filter((s) => g.holds.includes(s.group)).map((s) => s.label) })),
    { key: "mine", label: "Their own (person's menu)", lines: mineFor(job).map((s) => s.label) },
    { key: "setup", label: SETUP_GROUP.label, lines: now.includes("setup") ? ["School setup"] : [] },
  ];
  const groups = [...GROUPS.map((g) => ({ key: g.key, label: groupLabel(g.key, false) })), SETUP_GROUP];
  const asked = turnedOn.filter((c) => sensitive.has(c)).map((c) => vocab.find((r) => r.code === c)!.label);

  // the menu group is a column of its own (no free-text group rows across the table), the rows in the menu's order
  const groupOf = new Map(groups.map((g, i) => [g.key, { label: g.label, at: i }]));
  const rightRows = [...vocab].filter((r) => groupOf.has(r.group)).sort((a, b) => groupOf.get(a.group)!.at - groupOf.get(b.group)!.at);
  const rightColumns: Column<RightRow>[] = [
    { key: "menu", label: "Menu", width: "8rem", value: (r) => groupOf.get(r.group)?.label },
    {
      key: "page",
      label: "Page",
      value: (r) => r.label,
      cell: (r) => (
        <span className="flex flex-wrap items-center gap-[var(--space-2)]">
          {r.label}
          {r.sensitive ? (
            <span className="b-gchip" data-sensitive title="Sensitive: turning it on asks why">
              Sensitive
            </span>
          ) : null}
        </span>
      ),
    },
    {
      key: "open",
      label: "Open to this role",
      num: true,
      keep: true,
      width: "10rem",
      value: (r) => (rights.includes(r.code) ? "on" : "off"),
      cell: (r) => <Switch right={r} on={rights.includes(r.code)} toggle={() => flip(r.code)} locked={ownerOnly || (mine && !rights.includes(r.code))} />,
    },
  ];
  const reachColumns: Column<(typeof CHOICES)[number]>[] = [
    { key: "records", label: "Records", width: "24rem", value: (c) => c.label },
    {
      key: "whose",
      label: "Whose",
      num: true,
      keep: true,
      value: (c) => REACH_WORDS[reach[c.id]],
      cell: (c) => (
        <span role="radiogroup" aria-label={c.label} data-reach={c.id} className="b-seg">
                    {REACH_ORDER.filter((v) => v !== "own" || role.group === "own_classes").map((v) => (
                      <button
                        key={v}
                        disabled={ownerOnly || (mine && REACH_ORDER.indexOf(v) < REACH_ORDER.indexOf(base.reach[c.id]))}
                        type="button"
                        role="radio"
                        aria-checked={reach[c.id] === v}
                        data-reach-value={v}
                        onClick={() => (setReach((r) => ({ ...r, [c.id]: v })), setSaid(null))}
                        className={`cursor-pointer rounded-[var(--radius-control)] px-[var(--space-3)] font-semibold max-md:min-h-[var(--tap)] ${reach[c.id] === v ? "bg-[var(--action-soft)] text-[var(--action-soft-ink)]" : "text-[var(--ink-muted)]"}`}
                      >
                        {REACH_WORDS[v]}
                      </button>
                    ))}
                  </span>
      ),
    },
  ];

  return (
    <div className="grid gap-[var(--space-3)]" data-role-editor={role.code}>
      <div className="grid items-start gap-[var(--space-3)] md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <label className="grid max-w-xl gap-[var(--space-1)]">
          <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">Name</span>
          <input value={label} readOnly={ownerOnly} onChange={(e) => (setLabel(e.target.value), setSaid(null))} className="min-h-[var(--tap)] max-w-full rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] px-[var(--space-2)] text-[var(--ink)]" />
        </label>
        {ownerOnly ? <p data-owner-only>Only an owner changes this role.</p> : mine ? <p data-holds-role>You hold this role: someone else widens it.</p> : null}
        <section aria-label="Who has it" className="grid gap-[var(--space-1)]">
          <h3 className="text-[length:var(--text-label)] text-[var(--ink-muted)]">Who has it</h3>
          {holders.length || addable?.length ? (
            <Grants chips={holders} choices={addable ?? []} fixed={{ role: role.code }} addLabel="Add a person" pick="Person" />
          ) : (
            <p>Nobody holds this role yet. Give it on Staff and classes.</p>
          )}
        </section>
      </div>

      {/* the rights beside what follows from them, so the role reads in one screen at 1440 */}
      <div className="grid items-start gap-[var(--space-4)] xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section aria-label="What they open" className="grid gap-[var(--space-1)]">
        <h3 className="text-[length:var(--text-title-small)] font-semibold">What they open</h3>
        <DataTable
          label="What they open"
          columns={rightColumns}
          rows={rightRows}
          rowKey={(r) => r.code}
          limit={rightRows.length}
          more={{ page: 1, href: () => "" }}
          dense
        />
      </section>

      <div className="grid gap-[var(--space-4)]">
      <section aria-label="Whose records" className="grid gap-[var(--space-1)]">
        <h3 className="text-[length:var(--text-title-small)] font-semibold">Whose records</h3>
        <p className="text-[length:var(--text-label)] text-[var(--ink-muted)]">Checked by the database on every read, not only hidden here.</p>
        <DataTable label="Whose records" columns={reachColumns} rows={CHOICES} rowKey={(c) => c.id} limit={CHOICES.length} more={{ page: 1, href: () => "" }} />
      </section>

      <section aria-label="Their menu" className="grid gap-[var(--space-1)]">
        <h3 className="text-[length:var(--text-title-small)] font-semibold">Their menu</h3>
        <div className="grid gap-[var(--space-2)]">
          {menuGroups.map(({ key, label, lines }) => {
            const g = { key, label };
            return lines.length ? (
              <div key={g.key} data-menu-group={g.key}>
                <b className="text-[length:var(--text-label)] text-[var(--ink-muted)]">{g.label}</b>
                <ul className="flex flex-wrap gap-x-[var(--space-3)]">
                  {lines.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              </div>
            ) : null;
          })}
          {menuGroups.every((g) => !g.lines.length) ? <p>This role sees only Help.</p> : null}
        </div>
      </section>
      </div>
      </div>

      {asking ? (
        <Card role="dialog" aria-modal="true" aria-label="Why turn this on" className="grid gap-[var(--space-2)]">
          <h3 className="font-semibold">Why turn on {asked.join(", ")}?</h3>
          <p>It shows money, parents&apos; words, children&apos;s details or this page. The reason is kept with the change.</p>
          <label className="grid gap-[var(--space-1)]">
            <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">Reason</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-[var(--tap)] rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] px-[var(--space-2)] text-[var(--ink)]" />
          </label>
          {refusal ? <p role="alert">{refusal}</p> : null}
          <div className="flex gap-[var(--space-2)]">
            <Button type="button" onClick={allow} disabled={busy}>
              Allow
            </Button>
            <Button type="button" variant="outline" onClick={() => (setAsking(false), setRefusal(""))}>
              Cancel
            </Button>
          </div>
        </Card>
      ) : null}

      <Card compact className="flex flex-wrap items-center gap-[var(--space-2)]" data-save-bar>
        <p className="mr-auto" role="status">
          {said ? said.words : changes.length ? `${changes.length} ${changes.length === 1 ? "change" : "changes"} waiting: ${changes.join("; ")}` : "Nothing changed."}
        </p>
        <Button type="button" variant="outline" onClick={undo} disabled={busy || (!changes.length && !said)}>
          Undo
        </Button>
        <Button type="button" onClick={save} disabled={busy || ownerOnly || !changes.length}>
          Save
        </Button>
      </Card>
    </div>
  );
}
