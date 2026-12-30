import { EntityLink } from "@/components/entity-link";
import { EmptyState } from "@/components/empty-state";
import { KeyValue } from "@/components/key-value";
import type { Opened } from "@/components/detail-panel";
import type { Givable } from "@/lib/grants";
import type { Grant, StaffLine } from "@/lib/queries-coordinator";
import { AddJob } from "@/app/(app)/my-day/on-me-form";
import type { Request } from "@/app/(app)/staff/leave/data";
import { dates, KIND, PART } from "@/app/(app)/staff/leave/words";
import Link from "@/components/link";
import { dateWords } from "@/lib/week";
import { MoreAbout } from "@/components/more-about";
import { AddGrant, EndGrant } from "./grant-forms";
import { MessageThem } from "./message-them";
import { PhoneForm } from "./phone-form";

// One member of staff in the detail panel of Staff (page charter Part C, "Staff · Classes: keep, Workspace"): tabs Grants (every grant they
// were given, open or ended, with End on an open one and Add a class or role under them) · Roles (what they hold today, and the three whole counts
// the database stands behind, never ranked) · Leave (for whoever decides it) · WhatsApp. Above them, what is done with a person (ADR 0292):
// message them, give them a job, start a 1:1, their timetable, their pay; each only for whoever may. The name is the staff list's, which the page reads only for a viewer who may see names.

/** Who gave a role that was loaded with the school, not by a person: nobody to name. */
export const SETUP = "the school's setup";

export function personOpened(
  p: StaffLine,
  o: {
    grants: readonly Grant[];
    options: Givable | null;
    byName: (by: string) => string;
    tab?: string;
    closeHref: string;
    phone?: { phone: string | null; confirmed: boolean } | null;
    /** what the viewer may do with them; nothing of it on their own window's Message, Job and 1:1 */
    may: { me: string; message: boolean; people: readonly { id: string; name: string }[] | null; talk: boolean; pay: boolean };
    /** their leave requests, newest first; null when the viewer does not decide leave */
    leave: readonly Request[] | null;
  },
): Opened {
  const endable = new Set(o.options?.roles.map((r) => r.code));
  const held = o.grants.filter((g) => g.open);
  const grants = (
    <div className="grid gap-[var(--space-2)]" data-grants>
      {o.grants.length ? (
        <ul className="grid gap-[var(--space-1)]" aria-label={`${p.name}'s grants`}>
          {o.grants.map((g) => (
            <li key={g.id} data-grant={g.id} className="border-b border-[var(--line)] py-[var(--space-1)] text-[length:var(--text-label)]">
              {g.roleLabel} · {g.className ?? "every class"} · {g.subject ?? "every subject"} · <span className="whitespace-nowrap">{g.to ? `${dateWords(g.from)} to ${dateWords(g.to)}` : `since ${dateWords(g.from)}`}</span>{o.byName(g.by) === SETUP ? "" : ` · given by ${o.byName(g.by)}`}
              {g.open ? null : " · Ended"}
              {g.open && endable.has(g.roleCode) ? (
                <>
                  {" "}
                  <EndGrant grantId={g.id} what={`${g.roleLabel}, ${g.className ?? "every class"}`} />
                </>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState>No class or role yet.</EmptyState>
      )}
      {o.options ? <AddGrant key={p.id} staffId={p.id} options={o.options} /> : <p className="b-caption">Changing classes and roles is not available right now.</p>}
    </div>
  );
  const roles = (
    <div className="grid gap-[var(--space-3)]" data-roles>
      {held.length ? (
        <ul className="grid gap-[var(--space-1)] text-[length:var(--text-label)]" aria-label={`What ${p.name} holds today`}>
          {held.map((g) => (
            <li key={g.id}>
              {g.roleLabel} · {g.className ?? "every class"}
              {g.subject ? ` · ${g.subject}` : ""}
            </li>
          ))}
        </ul>
      ) : (
        <p className="b-caption">Holds no class or role today.</p>
      )}
      <KeyValue
        rows={[
          { label: "Sessions done of planned", value: p.planned ? `${p.done} of ${p.planned}` : "none planned", num: true },
          { label: "Notes confirmed", value: String(p.notesConfirmed ?? "not available"), num: true },
          { label: "Notes late", value: String(p.notesLate ?? "not available"), num: true },
          { label: "Lines accepted / changed / removed", value: p.lines ? `${p.lines.accepted} / ${p.lines.changed} / ${p.lines.removed}` : "none yet", num: true },
        ]}
      />
    </div>
  );
  const other = p.id !== o.may.me;
  const classes = [...new Map(held.flatMap((g) => (g.classId && g.className ? [[g.classId, g.className] as const] : [])))];
  const leave = o.leave?.length ? (
    <ul className="grid gap-[var(--space-1)] text-[length:var(--text-label)]" aria-label={`${p.name}'s leave`}>
      {o.leave.map((r) => (
        <li key={r.id} className="border-b border-[var(--line)] py-[var(--space-1)]">
          <span className="whitespace-nowrap">{dates(r)}</span> · {KIND[r.kind] ?? r.kind}
          {r.part === "whole" ? null : `, ${PART[r.part].toLowerCase()}`} · {r.status === "waiting" && other ? <Link href={`/staff/leave?r=${r.id}`}>waiting for an answer</Link> : r.status}
        </li>
      ))}
    </ul>
  ) : (
    <EmptyState>No leave asked for yet.</EmptyState>
  );
  return {
    key: `person:${p.id}`,
    kind: "period",
    icon: "educator",
    title: p.name,
    heading: <EntityLink kind="staff" id={p.id}>{p.name}</EntityLink>,
    line: `${p.roleLabel} · ${p.classes ? p.classes.join(", ") || "no class yet" : "every class"}`,
    closeHref: o.closeHref,
    actions: (
      <>
        {o.may.message && other ? <MessageThem staffId={p.id} /> : null}
        {o.may.people && other ? <AddJob key={p.id} people={o.may.people} me={o.may.me} to={p.id} /> : null}
        <MoreAbout
          name={p.name}
          links={[
            { label: "Start a 1:1", href: o.may.talk && other ? `/staff/one-to-one/new?with=${p.id}` : null },
            ...classes.map(([id, name]) => ({ label: classes.length === 1 ? "Timetable" : `${name} timetable`, href: `/timetable?class=${id}` })),
            { label: "Pay", href: o.may.pay ? "/setup/finance/pay" : null },
          ]}
        />
      </>
    ),
    tabs: [
      { key: "grants", label: "Classes and roles", body: grants },
      { key: "roles", label: "Their work", body: roles },
      ...(o.leave ? [{ key: "leave", label: "Leave", body: leave }] : []),
      { key: "phone", label: "WhatsApp", body: <PhoneForm key={p.id} staffId={p.id} phone={o.phone?.phone ?? null} confirmed={o.phone?.confirmed ?? false} /> },
    ],
    tab: o.tab,
  };
}
