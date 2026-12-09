import { sql } from "@/lib/db";
import { rightsVocabulary } from "@/lib/rights";
import { school, today } from "@/lib/queries-coordinator";
import { staffList } from "@/lib/queries";
import { rightWords, reachWords, type ReachMap } from "./words";

// What Roles and access reads (ADR 0174). A person's name comes from the staff list (`public.staff_list`, the accessor that logs who asked); a role's
// holders are the active people whose staff row names it plus the open grants of it today.

export type RoleRow = { code: string; label: string; scope: string; group: string | null; rights: string[]; own: ReachMap; effective: ReachMap };
export type Person = { id: string; name: string; email: string; codes: string[]; roles: string[]; classes: string; main: string | null; granted: string[] };

/** The Owner role (ADR 0174 item 8): only its holders change, give or end it. */
export const OWNER = "owner";

/** A role that can be given from this page is a campus role (`role_give` refuses the others): class roles are given with their class on Staff and classes. */
export const isClassRole = (scope: string) => scope === "class" || scope === "class_subject" || scope === "child";

export async function roles(): Promise<RoleRow[]> {
  const rows = await sql<{ code: string; label: string; scope: string; group: string | null; rights: string[]; reach: ReachMap; grp: ReachMap }[]>`
    select r.code, r.label, r.scope, r.access_group as "group", r.rights, r.reach,
           coalesce((select jsonb_object_agg(a.kind_code, a.reach) from access_reach a
                     where a.tenant_id = r.tenant_id and a.group_code = r.access_group), '{}'::jsonb) as grp
    from role r where r.tenant_id = ${school()} order by r.ord, r.label`;
  return rows.map((r) => ({ code: r.code, label: r.label, scope: r.scope, group: r.group, rights: r.rights, own: r.reach, effective: { ...r.grp, ...r.reach } }));
}

/** Every active person with the roles they hold today (their staff row's role and each open grant), by role code. */
export async function people(roleLabel: Map<string, string>): Promise<Person[]> {
  const [held, names] = await Promise.all([
    sql<{ staff_id: string; code: string | null; main: boolean }[]>`
      select s.id::text as staff_id, s.role_code as code, true as main from staff s where s.tenant_id = ${school()} and s.active
      union
      select g.staff_id::text, g.role_code, false from staff_role_grant g join staff s on s.id = g.staff_id and s.active
      where g.tenant_id = ${school()} and g.valid_from <= ${today()} and (g.valid_to is null or g.valid_to > ${today()})`,
    staffList(),
  ]);
  const by = new Map<string, Set<string>>();
  for (const h of held) by.set(h.staff_id, (by.get(h.staff_id) ?? new Set()).add(h.code ?? ""));
  return names
    .filter((p) => p.id && by.has(p.id))
    .map((p) => ({
      id: p.id!,
      name: p.name,
      email: p.email,
      codes: [...by.get(p.id!)!].filter((c) => c && roleLabel.has(c)),
      roles: [...by.get(p.id!)!].filter((c) => c && roleLabel.has(c)).map((c) => roleLabel.get(c)!),
      classes: (p.classes ?? []).join(", "),
      main: held.find((h) => h.staff_id === p.id && h.main)?.code ?? null,
      granted: held.filter((h) => h.staff_id === p.id && !h.main && h.code && roleLabel.has(h.code)).map((h) => h.code!),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export type ClassRole = { code: string; label: string; classLabel: string };

/** The class roles a person holds today, with their class (given on Staff and classes; this page only lists them). */
export async function classRoles(staffId: string): Promise<ClassRole[]> {
  return sql<ClassRole[]>`
    select g.role_code as code, r.label, coalesce(c.label, 'a class') as "classLabel"
    from staff_role_grant g join role r on r.tenant_id = g.tenant_id and r.code = g.role_code
    left join school_class c on c.id = g.school_class_id
    where g.tenant_id = ${school()} and g.staff_id = ${staffId} and r.scope <> 'campus'
      and g.valid_from <= ${today()} and (g.valid_to is null or g.valid_to > ${today()}) order by r.ord, c.label`;
}

export type Change = { id: string; when: string; who: string; role: string; what: string; reason: string };

/** The changes to roles, newest first, in words. */
export async function changes(): Promise<Change[]> {
  const [rows, vocab, names, labels] = await Promise.all([
    sql<{ id: string; op: string; row_id: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; by: string | null; reason: string | null; at: string }[]>`
      select l.id::text, l.op, l.row_id, l.before, l.after, l.staff_id::text as by, l.reason,
             to_char(l.at at time zone (select value #>> '{}' from config where key = 'school.time_zone'), 'DD Mon YYYY, HH24:MI') as at
      from change_log l where l.tenant_id = ${school()} and l.table_name in ('role', 'staff_role_grant') order by l.at desc, l.id limit 200`,
    rightsVocabulary(),
    staffList(),
    sql<{ code: string; label: string }[]>`select code, label from role where tenant_id = ${school()}`,
  ]);
  const who = new Map(names.map((p) => [p.id, p.name]));
  const label = new Map(labels.map((l) => [l.code, l.label]));
  return rows.map((r) => {
    if (r.op === "end" || (r.op === "insert" && r.row_id && (r.after as { staff_id?: string } | null)?.staff_id)) {
      const g = ((r.op === "end" ? r.before : r.after) ?? {}) as { staff_id?: string; role?: string };
      const role = (g.role && label.get(g.role)) || g.role || "a role";
      return { id: r.id, when: r.at, who: (r.by && who.get(r.by)) || "The school", role, what: `${r.op === "end" ? "Ended" : "Given"} ${role}: ${(g.staff_id && who.get(g.staff_id)) || "a person"}`, reason: r.reason ?? "" };
    }
    const a = (r.after ?? {}) as { label?: string; rights?: string[]; reach?: ReachMap; copied_from?: string };
    const b = (r.before ?? {}) as { label?: string; rights?: string[]; reach?: ReachMap };
    const said =
      r.op === "insert"
        ? [`New role, copied from ${a.copied_from ?? "another role"}`]
        : [...(b.label !== a.label ? [`Name: ${b.label} → ${a.label}`] : []), ...rightWords(vocab, b.rights ?? [], a.rights ?? []), ...reachWords(b.reach ?? {}, a.reach ?? {})];
    return { id: r.id, when: r.at, who: (r.by && who.get(r.by)) || "The school", role: a.label ?? r.row_id, what: said.join("; ") || "No change", reason: r.reason ?? "" };
  });
}

/** Listed under "Class roles": the roles that read only their own classes (by what they read, not by scope). */
export const readsOwnClasses = (r: RoleRow) => r.group === "own_classes";
