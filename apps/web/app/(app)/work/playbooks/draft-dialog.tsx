"use client";

// Work › Playbooks › "Draft from last year's files" (ADR 0260): choose the event and last year's files; the engine's model proposes a
// playbook; the person edits the steps in a grid (title, role, days before, instructions, do's and don'ts one to a line) and presses Save.
// Nothing is saved before that. "Keep these files in Documents" also files them (category Events) and links each to the steps ticked.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Dialog } from "@/components/dialog";
import { Notice } from "@/components/parts";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/action";
import { draftPlaybook, saveDraft, type DraftStep } from "./draft-actions";
import type { Role } from "./editors";

const FIELD = "min-h-[var(--tap)] w-full rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] px-[var(--space-2)] text-[var(--ink)]";
const AREA = `${FIELD} py-[var(--space-1)]`;
const LABEL = "grid gap-[var(--space-1)] text-[length:var(--text-label)] text-[var(--ink-muted)]";
const CELLS = "grid gap-[var(--space-2)] sm:grid-cols-2";

type Row = { key: number; title: string; role_code: string; days_before: string; instructions: string; dos: string; donts: string; files: number[] };
const lines = (s: string) => s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const asRow = (s: DraftStep, key: number): Row => ({ key, title: s.title, role_code: s.role_code, days_before: String(s.days_before), instructions: s.instructions, dos: s.dos.join("\n"), donts: s.donts.join("\n"), files: [] });

export function DraftFromFiles({ roles }: { roles: Role[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, go] = useTransition();
  const [files, setFiles] = useState<File[]>([]);
  const [event, setEvent] = useState("");
  const [name, setName] = useState("");
  const [purpose, setPurpose] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [unclear, setUnclear] = useState<string[]>([]);
  const [keep, setKeep] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; said: string } | null>(null);
  const reset = () => (setRows(null), setSaid(null), setUnclear([]), setFiles([]), setEvent(""), setKeep(false));
  const change = (key: number, p: Partial<Row>) => setRows((all) => all && all.map((r) => (r.key === key ? { ...r, ...p } : r)));

  const draft = () =>
    go(async () => {
      const f = new FormData();
      f.set("event", event);
      for (const x of files) f.append("file", x);
      const r = await draftPlaybook(f);
      if (!r.ok) return setSaid({ ok: false, said: r.said });
      setName(r.name);
      setPurpose(r.purpose);
      setUnclear(r.unclear);
      setRows(r.steps.map(asRow));
      setSaid({ ok: true, said: "Drafted. Read every step and change what you like. Nothing is saved until you press Save." });
    });

  const save = () =>
    go(async () => {
      if (!rows) return;
      const f = new FormData();
      f.set("name", name);
      f.set("purpose", purpose);
      f.set(
        "steps",
        JSON.stringify(rows.map((r) => ({ title: r.title, role_code: r.role_code, days_before: r.days_before.trim() === "" ? 0 : Number(r.days_before), instructions: r.instructions, dos: lines(r.dos), donts: lines(r.donts), files: r.files }))),
      );
      if (keep) {
        f.set("keep", "on");
        for (const x of files) f.append("file", x);
      }
      const r = await saveDraft(f);
      setSaid(r);
      if (r.ok && r.id) {
        setOpen(false);
        reset();
        router.push(`/work/playbooks/${r.id}`);
      }
    });

  return (
    <>
      <ActionButton kind="upload" type="button" onClick={() => (setSaid(null), setOpen(true))} data-playbook-draft>
        Draft from last year&apos;s files
      </ActionButton>
      <Dialog open={open} onClose={() => setOpen(false)} title="Draft from last year's files" wide>
        <div className="grid gap-[var(--space-3)]">
          <p className="m-0 text-[var(--ink-muted)]">Choose last year&apos;s papers for the event: the instruction page, the evaluation, the schedule, a WhatsApp chat exported as .txt. AI drafts the steps; you check them. Nothing is saved until you press Save.</p>
          {!rows ? (
            <form
              className="grid gap-[var(--space-3)]"
              aria-label="Draft from last year's files"
              onSubmit={(e) => {
                e.preventDefault();
                draft();
              }}
            >
              <label className={LABEL}>
                Event
                <input value={event} onChange={(e) => setEvent(e.target.value)} required maxLength={120} className={FIELD} placeholder="Annual Day" />
              </label>
              <label className={LABEL}>
                Last year&apos;s files (up to 8, together under 4 MB; PDF, Word, Excel or .txt)
                <input type="file" multiple accept=".pdf,.docx,.xlsx,.txt,.md,.csv" className={FIELD} onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
              </label>
              <div className="flex flex-wrap gap-[var(--space-2)]">
                <ActionButton kind="make" primary disabled={busy || !event.trim() || !files.length}>
                  {busy ? "Drafting…" : "Draft"}
                </ActionButton>
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <form
              className="grid gap-[var(--space-3)]"
              aria-label="The draft playbook"
              onSubmit={(e) => {
                e.preventDefault();
                save();
              }}
            >
              <div className={CELLS}>
                <label className={LABEL}>
                  Playbook name
                  <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} className={FIELD} />
                </label>
                <label className={LABEL}>
                  What it is for
                  <textarea value={purpose} onChange={(e) => setPurpose(e.target.value)} rows={2} maxLength={1000} className={AREA} />
                </label>
              </div>
              {unclear.length ? (
                <Notice tone="terracotta">
                  The files left these open: {unclear.join(" · ")}
                </Notice>
              ) : null}
              <div role="table" aria-label="Steps of the draft" className="grid gap-[var(--space-3)]">
                <div role="rowgroup" className="grid gap-[var(--space-3)]">
                  {rows.map((r, i) => (
                    <div role="row" key={r.key} data-draft-step={i} className="grid gap-[var(--space-2)] rounded-[var(--radius-control)] border border-[var(--line-control)] p-[var(--space-3)]">
                      <div className="grid gap-[var(--space-2)] sm:grid-cols-[1fr_auto_auto]">
                        <label role="cell" className={LABEL}>
                          Step {i + 1}: title
                          <input value={r.title} onChange={(e) => change(r.key, { title: e.target.value })} required maxLength={200} className={FIELD} />
                        </label>
                        <label role="cell" className={LABEL}>
                          Role
                          <select value={r.role_code} onChange={(e) => change(r.key, { role_code: e.target.value })} required className={FIELD}>
                            <option value="">Choose a role</option>
                            {roles.map((o) => (
                              <option key={o.code} value={o.code}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label role="cell" className={LABEL}>
                          Days before
                          <input type="number" inputMode="numeric" min={-60} max={365} step={1} value={r.days_before} onChange={(e) => change(r.key, { days_before: e.target.value })} className={`${FIELD} text-right`} />
                        </label>
                      </div>
                      <label role="cell" className={LABEL}>
                        Instructions
                        <textarea value={r.instructions} onChange={(e) => change(r.key, { instructions: e.target.value })} rows={2} maxLength={2000} className={AREA} />
                      </label>
                      <div className={CELLS}>
                        <label role="cell" className={LABEL}>
                          Do&apos;s (one to a line)
                          <textarea value={r.dos} onChange={(e) => change(r.key, { dos: e.target.value })} rows={2} className={AREA} />
                        </label>
                        <label role="cell" className={LABEL}>
                          Don&apos;ts (one to a line)
                          <textarea value={r.donts} onChange={(e) => change(r.key, { donts: e.target.value })} rows={2} className={AREA} />
                        </label>
                      </div>
                      {keep && files.length ? (
                        <fieldset role="cell" className="m-0 flex flex-wrap gap-[var(--space-3)] border-0 p-0">
                          <legend className="text-[length:var(--text-label)] text-[var(--ink-muted)]">Link these files to this step (read only)</legend>
                          {files.map((x, n) => (
                            <label key={n} className="flex min-h-[var(--tap)] items-center gap-[var(--space-1)]">
                              <input type="checkbox" checked={r.files.includes(n)} onChange={(e) => change(r.key, { files: e.target.checked ? [...r.files, n] : r.files.filter((m) => m !== n) })} />
                              {x.name}
                            </label>
                          ))}
                        </fieldset>
                      ) : null}
                      <div>
                        <Button type="button" variant="outline" onClick={() => setRows((all) => all && all.filter((x) => x.key !== r.key))} data-draft-step-remove={i}>
                          Take this step out
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <Button type="button" variant="outline" onClick={() => setRows((all) => all && [...all, { key: Math.max(0, ...all.map((x) => x.key)) + 1, title: "", role_code: "", days_before: "0", instructions: "", dos: "", donts: "", files: [] }])}>
                  Add a step
                </Button>
              </div>
              <label className="flex min-h-[var(--tap)] items-center gap-[var(--space-2)]">
                <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
                Keep these files in Documents
              </label>
              <div className="flex flex-wrap gap-[var(--space-2)]">
                <ActionButton kind="make" primary disabled={busy || !rows.length || !name.trim()}>
                  {busy ? "Saving…" : "Save as a playbook"}
                </ActionButton>
                <Button type="button" variant="outline" onClick={() => setRows(null)}>
                  Back to the files
                </Button>
              </div>
            </form>
          )}
          {said ? (
            <Notice tone={said.ok ? "neem" : "terracotta"} alert={!said.ok}>
              {said.said}
            </Notice>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}
