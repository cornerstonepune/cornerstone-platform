"use client";

// Setup › Tickets' editors (SO-ticket-setup): a row's Edit opens its fields in a window; Save does not save: it asks to confirm, saying what
// changes ("Reply within 60 min becomes 45 min"), and only "Yes, change it" writes (actions.ts), logged with the reason.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Dialog } from "@/components/dialog";
import { Button } from "@/components/ui/button";
import { Icon } from "@/lib/icons";
import { addType, saveLevel, saveType, type Saved } from "./actions";
import type { Level, RoleChoice, TType } from "./data";

const FIELD = "min-h-[var(--tap)] rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] px-[var(--space-2)] text-[var(--ink)]";
const LABEL = "grid gap-[var(--space-1)] text-[length:var(--text-label)] text-[var(--ink-muted)]";
const toNum = (v: string) => (v.trim() === "" ? null : Number(v));
const mins = (n: number) => (n % 60 === 0 && n >= 60 ? `${n / 60} h` : `${n} min`);

/** The edit-then-confirm window both editors share. `changes`: what the save changes, in words (none: nothing to save). */
function Window({ open, onClose, title, children, changes, reason, setReason, save, busy, said, confirmLabel }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; changes: string[]; reason: string; setReason: (s: string) => void; save: () => void; busy: boolean; said: Saved | null; confirmLabel: string }) {
  const [asking, setAsking] = useState(false);
  const close = () => (setAsking(false), onClose());
  return (
    <Dialog open={open} onClose={close} title={asking ? `${title}: confirm` : title}>
      {asking ? (
        <div className="grid gap-[var(--space-3)]">
          <ul className="m-0 grid gap-[var(--space-1)] pl-[var(--space-4)]" data-changes>
            {changes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <p className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">This is kept in the change log with your name.</p>
          <label className={LABEL}>
            Why (optional)
            <input value={reason} onChange={(e) => setReason(e.target.value)} className={FIELD} maxLength={200} />
          </label>
          {said && !said.ok ? <p role="alert" className="m-0 text-[var(--state-late)]">{said.said}</p> : null}
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <Button type="button" disabled={busy} onClick={save}>
              {confirmLabel}
            </Button>
            <Button type="button" variant="outline" onClick={() => setAsking(false)}>
              Back
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="grid gap-[var(--space-3)]"
          onSubmit={(e) => {
            e.preventDefault();
            if (changes.length) setAsking(true);
          }}
        >
          {children}
          {!changes.length ? <p className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">Nothing is changed yet.</p> : null}
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <Button type="submit" disabled={!changes.length}>
              Save
            </Button>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

export function LevelEditor({ level, roles }: { level: Level; roles: RoleChoice[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, go] = useTransition();
  const [said, setSaid] = useState<Saved | null>(null);
  const [reason, setReason] = useState("");
  const [f, setF] = useState({ label: level.label, reply: String(level.reply_minutes), clock: level.clock as string, owner: level.owner_role ?? "", tell: level.escalate_roles, repeat: level.repeat_minutes == null ? "" : String(level.repeat_minutes), most: String(level.max_reminders), close: level.auto_close_days == null ? "" : String(level.auto_close_days) });
  const name = (c: string) => roles.find((r) => r.code === c)?.label ?? c;
  const who = (c: string[]) => (c.length ? c.map(name).join(", ") : "nobody");
  const changes = [
    ...(f.label.trim() !== level.label ? [`Name "${level.label}" becomes "${f.label.trim()}"`] : []),
    ...(Number(f.reply) !== level.reply_minutes ? [`Reply within ${mins(level.reply_minutes)} becomes ${mins(Number(f.reply))}`] : []),
    ...(f.clock !== level.clock ? [`Clock ${level.clock === "school" ? "school hours" : "always"} becomes ${f.clock === "school" ? "school hours" : "always"}`] : []),
    ...(f.owner !== (level.owner_role ?? "") ? [`Owner ${level.owner_role ? name(level.owner_role) : "class educators"} becomes ${f.owner ? name(f.owner) : "class educators"}`] : []),
    ...([...f.tell].sort().join() !== [...level.escalate_roles].sort().join() ? [`Told when late: ${who(level.escalate_roles)} becomes ${who(f.tell)}`] : []),
    ...(toNum(f.repeat) !== level.repeat_minutes ? [`Repeat every ${level.repeat_minutes ? mins(level.repeat_minutes) : "never"} becomes ${f.repeat ? mins(Number(f.repeat)) : "never"}`] : []),
    ...(Number(f.most) !== level.max_reminders ? [`Reminders at most ${level.max_reminders} becomes ${f.most}`] : []),
    ...(toNum(f.close) !== level.auto_close_days ? [`Closes itself after ${level.auto_close_days ? `${level.auto_close_days} days` : "never"} becomes ${f.close ? `${f.close} days` : "never"}`] : []),
  ];
  const save = () =>
    go(async () => {
      const r = await saveLevel({ level: level.level, label: f.label, reply_minutes: Number(f.reply), clock: f.clock, owner_role: f.owner || null, escalate_roles: f.tell, repeat_minutes: toNum(f.repeat), max_reminders: Number(f.most), auto_close_days: toNum(f.close), reason });
      setSaid(r);
      if (r.ok) {
        setOpen(false);
        setReason("");
        router.refresh();
      }
    });
  return (
    <>
      <Button type="button" variant="outline" onClick={() => (setSaid(null), setOpen(true))} data-edit-level={level.level}>
        <Icon name="form" size={16} />
        Edit
      </Button>
      <Window open={open} onClose={() => setOpen(false)} title={`Level ${level.level} · ${level.label}`} changes={changes} reason={reason} setReason={setReason} save={save} busy={busy} said={said} confirmLabel="Yes, change it">
        <label className={LABEL}>
          Name
          <input name="label" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} className={FIELD} />
        </label>
        <label className={LABEL}>
          Reply within (minutes)
          <input name="reply_minutes" inputMode="numeric" value={f.reply} onChange={(e) => setF({ ...f, reply: e.target.value })} className={FIELD} />
        </label>
        <label className={LABEL}>
          Clock
          <select name="clock" value={f.clock} onChange={(e) => setF({ ...f, clock: e.target.value })} className={FIELD}>
            <option value="school">School hours</option>
            <option value="always">Always</option>
          </select>
        </label>
        <label className={LABEL}>
          Owner
          <select name="owner" value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })} className={FIELD}>
            <option value="">Class educators</option>
            {roles.map((r) => (
              <option key={r.code} value={r.code}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="m-0 grid gap-[var(--space-1)] border-0 p-0">
          <legend className={LABEL}>Told when late</legend>
          <div className="flex flex-wrap gap-x-[var(--space-3)]">
            {roles.map((r) => (
              <label key={r.code} className="inline-flex min-h-[var(--tap)] items-center gap-[var(--space-1)]">
                <input type="checkbox" checked={f.tell.includes(r.code)} onChange={(e) => setF({ ...f, tell: e.target.checked ? [...f.tell, r.code] : f.tell.filter((c) => c !== r.code) })} />
                {r.label}
              </label>
            ))}
          </div>
        </fieldset>
        <label className={LABEL}>
          Repeat every (minutes; empty: never)
          <input name="repeat_minutes" inputMode="numeric" value={f.repeat} onChange={(e) => setF({ ...f, repeat: e.target.value })} className={FIELD} />
        </label>
        <label className={LABEL}>
          Reminders at most (then it stops; counted in school hours on a school-hours level)
          <input name="max_reminders" inputMode="numeric" value={f.most} onChange={(e) => setF({ ...f, most: e.target.value })} className={FIELD} />
        </label>
        <label className={LABEL}>
          Closes itself after (days; empty: never)
          <input name="auto_close_days" inputMode="numeric" value={f.close} onChange={(e) => setF({ ...f, close: e.target.value })} className={FIELD} />
        </label>
      </Window>
    </>
  );
}

export function TypeEditor({ type, groups }: { type?: TType; groups: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, go] = useTransition();
  const [said, setSaid] = useState<Saved | null>(null);
  const [reason, setReason] = useState("");
  const fresh = !type;
  const [f, setF] = useState({ group: type?.group_label ?? groups[0] ?? "", label: type?.label ?? "", level: String(type?.level ?? 2), active: type?.active ?? true });
  const changes = fresh
    ? f.label.trim() && f.group.trim()
      ? [`Add the type "${f.label.trim()}" in ${f.group.trim()}, starting at level ${f.level}`]
      : []
    : [
        ...(f.group.trim() !== type.group_label ? [`Group "${type.group_label}" becomes "${f.group.trim()}"`] : []),
        ...(f.label.trim() !== type.label ? [`Name "${type.label}" becomes "${f.label.trim()}"`] : []),
        ...(Number(f.level) !== type.level ? [`Starts at level ${type.level} becomes level ${f.level}`] : []),
        ...(f.active !== type.active ? [f.active ? "Back in use" : "Stopped: new tickets cannot take it, old ones keep it"] : []),
      ];
  const save = () =>
    go(async () => {
      const r = fresh ? await addType({ group_label: f.group, label: f.label, level: Number(f.level), reason }) : await saveType({ code: type.code, group_label: f.group, label: f.label, level: Number(f.level), active: f.active, reason });
      setSaid(r);
      if (r.ok) {
        setOpen(false);
        setReason("");
        if (fresh) setF({ ...f, label: "" });
        router.refresh();
      }
    });
  return (
    <>
      {fresh ? (
        <Button type="button" onClick={() => (setSaid(null), setOpen(true))} data-add-type>
          <Icon name="next" size={16} />
          Add a type
        </Button>
      ) : (
        <Button type="button" variant="outline" onClick={() => (setSaid(null), setOpen(true))} data-edit-type={type.code}>
          <Icon name="form" size={16} />
          Edit
        </Button>
      )}
      <Window open={open} onClose={() => setOpen(false)} title={fresh ? "Add a type" : `Type · ${type.label}`} changes={changes} reason={reason} setReason={setReason} save={save} busy={busy} said={said} confirmLabel={fresh ? "Yes, add it" : "Yes, change it"}>
        <label className={LABEL}>
          Group
          <input name="group_label" list="ticket-groups" value={f.group} onChange={(e) => setF({ ...f, group: e.target.value })} className={FIELD} />
          <datalist id="ticket-groups">
            {groups.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
        </label>
        <label className={LABEL}>
          Name
          <input name="label" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} className={FIELD} />
        </label>
        <label className={LABEL}>
          Starts at level
          <select name="level" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })} className={FIELD}>
            {[4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                Level {n}
              </option>
            ))}
          </select>
        </label>
        {fresh ? null : (
          <label className="inline-flex min-h-[var(--tap)] items-center gap-[var(--space-1)]">
            <input type="checkbox" name="active" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
            In use
          </label>
        )}
      </Window>
    </>
  );
}
