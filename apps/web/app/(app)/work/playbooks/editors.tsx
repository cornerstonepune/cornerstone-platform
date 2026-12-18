"use client";

// Work › Playbooks' windows (ADR 0260): New playbook, Change a playbook (its words and keeper), Add or Change a step (days before, role,
// instructions, do's and don'ts, and the library documents with what each is for), and the two removals, each asked twice.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Dialog } from "@/components/dialog";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/action";
import { savePlaybook, saveStep, removePlaybook, type Said } from "./actions";

const FIELD = "min-h-[var(--tap)] rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] px-[var(--space-2)] text-[var(--ink)]";
const AREA = `${FIELD} py-[var(--space-1)]`;
const LABEL = "grid gap-[var(--space-1)] text-[length:var(--text-label)] text-[var(--ink-muted)]";

export type Staff = { id: string; name: string };
export type Role = { code: string; label: string };
export type LibraryDoc = { id: string; title: string; category: string };
export type StepValue = { id: string; title: string; role_code: string | null; days_before: number; instructions: string | null; dos: string[]; donts: string[]; docs: { document_id: string; need: string }[] };
export type PlaybookValue = { id: string; name: string; kind: "event" | "job"; purpose: string | null; keeper_id: string | null };

export const NEED_WORDS: Record<string, string> = { must_send: "Must send", reference: "Read only", fill_in: "Fill in" };

function Words({ said }: { said: Said | null }) {
  if (!said) return null;
  return (
    <p role={said.ok ? "status" : "alert"} className={`m-0 ${said.ok ? "text-[var(--state-ok)]" : "text-[var(--state-late)]"}`}>
      {said.said}
    </p>
  );
}

/** The playbook's own words: a new one (`playbook` absent) or the one given. */
export function PlaybookEditor({ playbook, staff, primary }: { playbook?: PlaybookValue; staff: Staff[]; primary?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, go] = useTransition();
  const [said, setSaid] = useState<Said | null>(null);
  const title = playbook ? "Change the playbook" : "New playbook";
  return (
    <>
      <ActionButton kind="make" primary={primary} type="button" onClick={() => (setSaid(null), setOpen(true))} data-playbook-edit={playbook ? "change" : "new"}>
        {title}
      </ActionButton>
      <Dialog open={open} onClose={() => setOpen(false)} title={title}>
        <form
          className="grid gap-[var(--space-3)]"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            go(async () => {
              const r = await savePlaybook(data);
              setSaid(r);
              if (r.ok) {
                setOpen(false);
                if (playbook) router.refresh();
                else if (r.id) router.push(`/work/playbooks/${r.id}`);
              }
            });
          }}
        >
          {playbook ? <input type="hidden" name="playbook" value={playbook.id} /> : null}
          <label className={LABEL}>
            Name
            <input name="name" required maxLength={120} defaultValue={playbook?.name} className={FIELD} placeholder="Learning Showcase" />
          </label>
          <label className={LABEL}>
            Kind
            <select name="kind" defaultValue={playbook?.kind ?? "event"} className={FIELD}>
              <option value="event">Event (a day with many tasks)</option>
              <option value="job">Job (one task done again and again)</option>
            </select>
          </label>
          <label className={LABEL}>
            What it is for
            <textarea name="purpose" rows={3} maxLength={600} defaultValue={playbook?.purpose ?? ""} className={AREA} />
          </label>
          <label className={LABEL}>
            Keeper (who keeps it true)
            <select name="keeper" defaultValue={playbook?.keeper_id ?? ""} className={FIELD}>
              <option value="">Me</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <Words said={said} />
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <ActionButton kind="make" primary disabled={busy}>
              {busy ? "Saving…" : playbook ? "Save" : "Make it"}
            </ActionButton>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

/** A step: a new one (`step` absent) or the one given. */
export function StepEditor({ playbook, step, roles, library, kind }: { playbook: string; step?: StepValue; roles: Role[]; library: LibraryDoc[]; kind: "event" | "job" }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [busy, go] = useTransition();
  const [said, setSaid] = useState<Said | null>(null);
  const need = (id: string) => step?.docs.find((d) => d.document_id === id)?.need ?? "";
  const title = step ? "Change the step" : "Add a step";
  return (
    <>
      {step ? (
        <Button type="button" variant="outline" onClick={() => (setSaid(null), setRemoving(false), setOpen(true))} data-step-change={step.id}>
          Change
        </Button>
      ) : (
        <ActionButton kind="make" type="button" onClick={() => (setSaid(null), setRemoving(false), setOpen(true))} data-step-add>
          Add a step
        </ActionButton>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title={title} wide>
        <form
          className="grid gap-[var(--space-3)]"
          aria-label={title}
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            go(async () => {
              const r = await saveStep(data);
              setSaid(r);
              if (r.ok) {
                setOpen(false);
                router.refresh();
              }
            });
          }}
        >
          <input type="hidden" name="playbook" value={playbook} />
          {step ? <input type="hidden" name="step" value={step.id} /> : null}
          <label className={LABEL}>
            What to do
            <input name="title" required maxLength={160} defaultValue={step?.title} className={FIELD} placeholder="Send the evaluation sheet to every class teacher" />
          </label>
          <div className="grid gap-[var(--space-3)] sm:grid-cols-2">
            <label className={LABEL}>
              Who does it
              <select name="role" defaultValue={step?.role_code ?? ""} className={FIELD}>
                <option value="">Whoever the event owner picks</option>
                {roles.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={LABEL}>
              {kind === "event" ? "Days before the event" : "Days before it is due"}
              <input name="days" type="number" min={0} max={400} required defaultValue={step?.days_before ?? 0} className={FIELD} />
            </label>
          </div>
          <label className={LABEL}>
            Instructions
            <textarea name="instructions" rows={4} maxLength={4000} defaultValue={step?.instructions ?? ""} className={AREA} />
          </label>
          <div className="grid gap-[var(--space-3)] sm:grid-cols-2">
            <label className={LABEL}>
              Do&apos;s (one a line)
              <textarea name="dos" rows={4} defaultValue={step?.dos.join("\n") ?? ""} className={AREA} />
            </label>
            <label className={LABEL}>
              Don&apos;ts (one a line)
              <textarea name="donts" rows={4} defaultValue={step?.donts.join("\n") ?? ""} className={AREA} />
            </label>
          </div>
          <fieldset className="m-0 grid gap-[var(--space-1)] border-0 p-0">
            <legend className="text-[length:var(--text-label)] text-[var(--ink-muted)]">Documents from the library (what the person needs for this step)</legend>
            {library.length ? (
              library.map((d) => (
                <label key={d.id} className="grid min-h-[var(--tap)] items-center gap-[var(--space-2)] sm:grid-cols-[1fr_12rem]">
                  <span>
                    {d.title} <span className="text-[var(--ink-muted)]">· {d.category}</span>
                  </span>
                  <select name={`doc:${d.id}`} defaultValue={need(d.id)} className={FIELD} aria-label={`${d.title}: what it is for`}>
                    <option value="">Not used here</option>
                    <option value="must_send">Must send</option>
                    <option value="reference">Read only</option>
                    <option value="fill_in">Fill in</option>
                  </select>
                </label>
              ))
            ) : (
              <p className="m-0 text-[var(--ink-muted)]">The library has no documents yet. Add them in Setup › Documents.</p>
            )}
          </fieldset>
          <Words said={said} />
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <ActionButton kind="make" primary disabled={busy}>
              {busy ? "Saving…" : "Save the step"}
            </ActionButton>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            {step ? (
              removing ? (
                <>
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={busy}
                    onClick={() =>
                      go(async () => {
                        const d = new FormData();
                        d.set("playbook", playbook);
                        d.set("step", step.id);
                        const r = await removePlaybook(d);
                        setSaid(r);
                        if (r.ok) {
                          setOpen(false);
                          router.refresh();
                        }
                      })
                    }
                  >
                    Yes, take the step away
                  </Button>
                  <Button type="button" variant="outline" onClick={() => setRemoving(false)}>
                    Keep it
                  </Button>
                </>
              ) : (
                <Button type="button" variant="outline" onClick={() => setRemoving(true)}>
                  Take the step away
                </Button>
              )
            ) : null}
          </div>
        </form>
      </Dialog>
    </>
  );
}

/** Taking the whole playbook away, asked twice; tasks already made keep their copy. */
export function RemovePlaybook({ playbook }: { playbook: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, go] = useTransition();
  const [said, setSaid] = useState<Said | null>(null);
  return (
    <span className="inline-flex flex-wrap items-center gap-[var(--space-2)]">
      {asking ? (
        <>
          <Button
            type="button"
            variant="destructive"
            disabled={busy}
            onClick={() =>
              go(async () => {
                const d = new FormData();
                d.set("playbook", playbook);
                const r = await removePlaybook(d);
                setSaid(r);
                if (r.ok) router.push("/work/playbooks");
              })
            }
          >
            Yes, take the playbook away
          </Button>
          <Button type="button" variant="outline" onClick={() => setAsking(false)}>
            Keep it
          </Button>
        </>
      ) : (
        <Button type="button" variant="outline" onClick={() => setAsking(true)} data-playbook-remove>
          Take the playbook away
        </Button>
      )}
      <Words said={said} />
    </span>
  );
}
