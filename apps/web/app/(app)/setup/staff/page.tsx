import { StatusChip } from "@/components/status-chip";
import Link from "@/components/link";
import { EntityLink, EntityText } from "@/components/entity-link";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { DetailPanel, parseOpen } from "@/components/detail-panel";
import { FilterBar } from "@/components/filter-bar";
import { NotYours } from "@/components/not-yours";
import { requireStaff } from "@/lib/auth";
import { givable } from "@/lib/grants";
import { grantChanges, grantsOf, schoolFacts, shortDate, namesMayShow, staffLines, type StaffLine } from "@/lib/queries-coordinator";
import { rolesHeld } from "@/lib/queries-staff";
import { NOT_ADDED } from "@/lib/staff-add";
import { Notice } from "@/components/parts";
import { AddPerson } from "./add-person";
import { LoadNumbers } from "./load-numbers";
import { reachable, staffReach, type Reach } from "@/lib/work-reach";
import { SETUP, personOpened } from "./person-panel";
import type { Column } from "@/lib/ux-rules";
import { mayDecide, myRequests } from "@/app/(app)/staff/leave/data";
import { mayHold } from "@/app/(app)/staff/one-to-one/data";
import { mayFinance } from "@/app/(app)/setup/finance/data";
import { staffNames } from "@/lib/work";
import { myRights, needRight } from "@/lib/rights";
import { sql } from "@/lib/db";

/** The person's WhatsApp number (ADR 0260), read through its door: theirs, or anyone's for whoever keeps Staff. */
async function staffPhone(id: string): Promise<{ phone: string | null; confirmed: boolean } | null> {
  const [r] = await sql<{ phone: string | null; phone_ok_at: Date | null }[]>`select phone, phone_ok_at from public.staff_phone(${id}::uuid)`;
  return r ? { phone: r.phone, confirmed: !!r.phone_ok_at } : null;
}

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/setup/staff";

// Staff (docs/frontend/screens.json `staff`, UI-5; page charter Part C "Staff · Classes: keep, Workspace"). On the left who holds which
// role for which class, and three numbers per person that the database can stand behind. The rows are in the role's own order then name
// and cannot be sorted by the numbers (no sort link, no rank, no ordinal, no colour on a number): the school decides what they mean. A
// person opens on the right (`?open=person:<id>`; the old `?person=<id>` still opens them) with their Grants and Roles; a grant is given or
// ended there (the engine's routes), never edited or deleted. Names are `pii`: only the 'everything' group sees them.
export default async function StaffPage({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Staff" />;
  // the staff reach refuses first, in its own words (its tests name them); then the line's right (ADR 0198)
  await needRight("families");
  const q = await searchParams;
  const [{ lines: all, answered }, reach] = await Promise.all([staffLines(me.email), staffReach().catch(() => new Map<string, Reach>())]);
  const text = q.q?.trim().toLowerCase();
  const notReachable = q.reach === "not";
  const byRole0 = all.filter((p) => (!q.role || p.roleLabel === q.role) && (!text || `${p.name} ${p.email}`.toLowerCase().includes(text)));
  const shown = notReachable ? byRole0.filter((p) => !reachable(reach.get(p.id))) : byRole0;
  const notCount = byRole0.filter((p) => !reachable(reach.get(p.id))).length;
  const want = parseOpen(q.open) ?? (q.person ? { kind: "person", id: q.person } : null);
  const open = want?.kind === "person" ? all.find((p) => p.id === want.id) : undefined;
  const rights = await myRights();
  const [grants, held, options, changes, facts, phone, people, talk, pay, decides] = await Promise.all([
    open ? grantsOf(open.id) : Promise.resolve([]),
    rolesHeld(),
    open ? givable(me.email) : Promise.resolve(null),
    q.changes === "1" ? grantChanges() : Promise.resolve([]),
    schoolFacts(),
    open ? staffPhone(open.id) : Promise.resolve(null),
    // a job is a task on their list: whoever holds My day and Work gives one (on-me-actions.ts checks both again)
    open && rights.includes("today") && rights.includes("work") ? staffNames() : Promise.resolve(null),
    open ? mayHold() : Promise.resolve(false),
    open ? mayFinance() : Promise.resolve(false),
    open && me.id && rights.includes("leave") ? mayDecide(me.id) : Promise.resolve(false),
  ]);
  const leave = open && decides ? await myRequests(open.id) : null;
  // a grant is signed with the coordinator's staff id (the engine's give), older ones with a word: the name when the list knows the id
  const names = new Map(all.map((p) => [p.id, p.name]));
  const byName = (by: string) => names.get(by) ?? (/^[0-9a-f]{8}-/i.test(by) ? "a former member of staff" : /^\p{Ll}/u.test(by) ? SETUP : by);
  const roles = [...new Set(all.map((p) => p.roleLabel))];
  // this address with the filters kept and the panel as asked: the row links and the panel's close keep what the list shows
  const here = (over: { open?: string } = {}) => {
    const u = new URLSearchParams(Object.entries({ role: q.role, q: q.q, reach: q.reach, ...over }).filter((e): e is [string, string] => !!e[1]));
    return u.size ? `${HERE}?${u}` : HERE;
  };
  const columns: Column<StaffLine>[] = [
    {
      key: "name",
      label: "Name",
      keep: true,
      value: (p) => p.name,
      cell: (p) => (
        <Link href={here({ open: `person:${p.id}` })} scroll={false} data-staff-row data-open-key={`person:${p.id}`} aria-current={open?.id === p.id ? "true" : undefined}>
          <EntityLink kind="staff" id={p.id} inside>{p.name}</EntityLink>
        </Link>
      ),
    },
    { key: "role", label: "Role", keep: true, value: (p) => p.roleLabel },
    { key: "class", label: "Class", keep: true, value: (p) => (p.classes ? p.classes.join(", ") : "Every class"), cell: (p) => (p.classes ? !p.classes.length ? null : <span className="flex flex-wrap gap-[var(--space-1)]">{p.classes.map((c) => <EntityLink key={c} kind="class" id={null}>{c}</EntityLink>)}</span> : "Every class") },
    {
      key: "reach",
      label: "Reach",
      width: "17rem",
      line: true,
      value: (p) => {
        const r = reach.get(p.id);
        if (!r) return "Not reachable";
        const bits = [r.phone_saved ? (r.phone_ok ? "WhatsApp yes" : "WhatsApp number, not confirmed") : "No WhatsApp number", r.devices ? `${r.devices} ${r.devices === 1 ? "phone" : "phones"} on` : "No phone alerts", r.confirmed ? "test confirmed" : r.devices ? "test not confirmed" : null];
        return bits.filter(Boolean).join(" · ");
      },
      // a phone we can reach is a green chip; one we cannot is amber: work for the office, not an alarm on every row
      cell: (p) => {
        const r = reach.get(p.id);
        return (
          <span className="flex flex-wrap gap-[var(--space-1)]">
            <StatusChip state={!r?.phone_saved ? "waiting" : r.phone_ok ? "done" : "notYet"} words={r?.phone_saved ? (r.phone_ok ? "WhatsApp yes" : "WhatsApp not confirmed") : "No WhatsApp number"} compact />
            {r?.devices ? <StatusChip state={r.confirmed ? "done" : "waiting"} words={`${r.devices} ${r.devices === 1 ? "phone" : "phones"} on, ${r.confirmed ? "test confirmed" : "test not confirmed"}`} compact /> : null}
          </span>
        );
      },
    },
    { key: "sessions", label: "Sessions done", width: "8.5rem", num: true, value: (p) => (p.planned ? `${p.done} of ${p.planned}` : null) },
    { key: "confirmed", label: "Notes confirmed", width: "9.5rem", num: true, value: (p) => p.notesConfirmed },
    { key: "late", label: "Notes late", width: "6.5rem", num: true, value: (p) => p.notesLate },
    { key: "lines", label: "Lines accepted / changed / removed", width: "18rem", num: true, value: (p) => (p.lines ? `${p.lines.accepted} / ${p.lines.changed} / ${p.lines.removed}` : null) },
  ];
  type GrantChange = (typeof changes)[number];
  const changeColumns: Column<GrantChange>[] = [
    { key: "what", label: "What changed", value: (c) => c.line, cell: (c) => <EntityText text={c.line} name={c.who} kind="staff" id={c.whoId} /> },
    { key: "by", label: "By", width: "16rem", value: (c) => c.note, cell: (c) => <EntityText text={c.note} name={c.by} kind="staff" id={c.byId} /> },
    { key: "at", label: "When", width: "8rem", value: (c) => shortDate(c.at) },
  ];
  // the summary: how many people, and how many hold each of the first three roles in the roles' own order (whole counts, never a rank)
  // the counts are the role tags over the one list (no number band beside it)
  const byRole = [...Map.groupBy([...all].sort((a, b) => a.roleOrd - b.roleOrd), (p) => p.roleLabel)];
  return (
    <Screen
      stage={facts.now ? `Fortnight ${facts.now.number ?? ""}, ${shortDate(facts.now.from)} to ${shortDate(facts.now.to)}` : ""}
      title="Staff"
      purpose="Who teaches which class."
      action={<div className="flex flex-wrap gap-[var(--space-2)]"><AddPerson roles={held} /><LoadNumbers /></div>}
      panel={
        <DetailPanel
          open={open ? personOpened(open, { grants, options, byName, tab: q.tab, closeHref: here(), phone, leave, may: { me: me.id ?? "", message: rights.includes("work"), people, talk, pay } }) : null}
          summary={{ title: "The staff", stats: [] }}
        />
      }
    >
      {q.added ? (
        q.added === "nomail" ? (
          <Notice tone="terracotta">
            The new member of staff is on the staff list, but no link was emailed: this site cannot send email yet. They cannot sign in with a password until it can. Their classes and subjects come from their grants.
          </Notice>
        ) : (
          <Notice tone="neem">
            The new member of staff is on the staff list, and a link to set their own password is on its way to their email. It works once and lasts seven days. Their classes and subjects come from their grants.
          </Notice>
        )
      ) : null}
      {q.refused ? <Notice tone="terracotta">Nobody was added: {NOT_ADDED[q.refused] ?? "that cannot be saved"}.</Notice> : null}
      {q.denied ? <Notice tone="terracotta">Nothing changed: only the coordinators can change the staff list.</Notice> : null}
      {answered ? null : <p className="text-[length:var(--text-label)] text-[var(--ink-muted)] mb-2">The note counts are not available right now.</p>}
      <FilterBar
        action={HERE}
        filters={[]}
        segments={[
          {
            name: "role", label: "Role", value: q.role && roles.includes(q.role) ? q.role : "", pick: true,
            all: { value: "", label: "Every role", count: all.length },
            options: byRole.map(([label, people]) => ({ value: label, label, count: people.length })),
          },
          {
            name: "reach", label: "Reach", value: notReachable ? "not" : "",
            all: { value: "", label: "Everyone", count: byRole0.length },
            options: [{ value: "not", label: "Not reachable", count: notCount, state: "act" as const }],
          },
        ]}
        search={{ name: "q", value: q.q, placeholder: "Find a person" }}
        keep={{ open: q.open }}
      />
      {shown.length ? (
        <DataTable
          label="Staff"
          wide
          columns={columns}
          rows={shown}
          rowKey={(p) => p.id}
          limit={shown.length}
          more={{ page: 1, href: () => HERE }}
        />
      ) : (
        <p className="text-[length:var(--text-label)] text-[var(--ink-muted)] mt-2">Nobody matches these filters.</p>
      )}
      {/* one list a view: the grant changes are one link away, not a second list under the staff */}
      {q.changes === "1" ? (
        <section aria-labelledby="grant-changes" className="mt-[var(--space-6)] grid gap-[var(--space-2)]">
          <h2 id="grant-changes" className="text-[length:var(--text-title-section)] font-semibold">Last changes to classes and roles</h2>
          {changes.length ? (
            <DataTable label="Last changes to classes and roles" columns={changeColumns} rows={changes} rowKey={(c) => c.id} more={{ page: 1, href: () => HERE }} />
          ) : (
            <p className="text-[length:var(--text-label)] text-[var(--ink-muted)]">No class or role has been given or ended yet.</p>
          )}
        </section>
      ) : (
        <Link href={`${HERE}?changes=1`} className="inline-flex min-h-[var(--tap)] items-center" data-grant-changes>Last changes to classes and roles</Link>
      )}
    </Screen>
  );
}
