import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { NotYours } from "@/components/not-yours";
import { StatTiles } from "@/components/stat-tile";
import { requireStaff } from "@/lib/auth";
import { requireRight, rightsVocabulary } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import Link from "@/components/link";
import { OWNER, changes, isClassRole, people, readsOwnClasses, roles, type Change, type Person, type RoleRow } from "./data";
import { NewRole } from "./new-role";
import { PersonPanel } from "./person";
import { RoleEditor } from "./role-editor";
import { CHOICES, REACH_WORDS, choiceValue } from "./words";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/setup/roles";
const TABS = ["roles", "people", "grid", "changes"] as const;
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";

// Roles and access (SO-roles, ADR 0174; design/wireframes/SO-roles.html): School setup > Roles and access. A role is a set of switches (what its holders
// open) and four choices of whose records it reads; a person holds every role they have and gets everything any of them allows. Roles | People | Grid |
// Changes are links (?tab=), the role is ?role=<code>. Saving is `role_save` (a sensitive right asks why); the grid and the people list only read.
export default async function RolesPage({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await requireRight("roles"))) return <NotYours what="Roles and access" right />;
  const q = await searchParams;
  const tab = TABS.find((t) => t === q.tab) ?? "roles";
  const [all, vocab] = await Promise.all([roles(), rightsVocabulary()]);
  const there = await people(new Map(all.map((r) => [r.code, r.label])));
  const role = all.find((r) => r.code === q.role) ?? all[0];
  const noRole = there.filter((p) => !p.roles.length);
  const open = tab === "people" ? there.find((p) => p.id === q.person) : undefined;
  // an owner (ADR 0174 item 8: an open grant of 'owner') manages every role including Owner; nobody else touches Owner
  const owner = !!there.find((p) => p.id === me.id)?.granted.includes(OWNER);
  const note = tab === "changes" ? await changes() : [];

  return (
    <Screen
      stage="School setup"
      title="Roles and access"
      purpose="What each role can see and do. A person with several roles gets everything they allow."
      next={{ href: "/setup/staff", label: "Staff and classes" }}
      panel={open ? <PersonPanel person={open} all={all} vocab={vocab} self={open.id === me.id} owner={owner} closeHref={`${HERE}?tab=people`} /> : undefined}
    >
      <StatTiles
        label="Roles and access in numbers"
        stats={[
          { id: "roles", n: all.length, line: "roles" },
          { id: "people", n: there.length, line: "staff on the list" },
          { id: "norole", n: noRole.length, line: "people with no role: they see only Help", tone: noRole.length ? "act" : "ok" },
        ]}
      />
      <FilterBar
        action={HERE}
        filters={[]}
        keep={{ role: q.role }}
        segments={{
          name: "tab",
          label: "Roles and access",
          all: { value: "roles", label: "Roles" },
          options: [
            { value: "people", label: "People" },
            { value: "grid", label: "Grid" },
            { value: "changes", label: "Changes" },
          ],
          value: tab,
        }}
      />
      {tab === "roles" && role ? <RolesTab all={all} role={role} vocab={vocab} there={there} me={me.id} owner={owner} /> : null}
      {tab === "people" ? <PeopleTab there={there} open={open?.id} /> : null}
      {tab === "grid" ? <GridTab all={all} vocab={vocab} /> : null}
      {tab === "changes" ? <ChangesTab rows={note} page={Math.max(1, Math.floor(Number(q.page)) || 1)} /> : null}
    </Screen>
  );
}

/** What a role reads, in one line for the list. */
function reachLine(r: RoleRow): string {
  if (r.group === "own_classes") return "Their classes";
  if (r.group === "everything" && !Object.keys(r.own).length) return "Whole school";
  if (CHOICES.every((c) => choiceValue(r.effective, c.id) === "none")) return "Nothing extra";
  const work = choiceValue(r.effective, "work");
  return work === "all" ? "Whole school" : work === "own" ? "Their classes" : "Whole school, no children's work";
}

function RolesTab({ all, role, vocab, there, me, owner }: { all: RoleRow[]; role: RoleRow; vocab: Awaited<ReturnType<typeof rightsVocabulary>>; there: Person[]; me?: string; owner: boolean }) {
  const ownerOnly = role.code === OWNER && !owner;
  const sensitive = new Set(vocab.filter((v) => v.sensitive).map((v) => v.code));
  const holders = there.filter((p) => p.codes.includes(role.code));
  const count = (r: RoleRow) => there.filter((p) => p.codes.includes(r.code)).length;
  const columns: Column<RoleRow>[] = [
    {
      key: "role", label: "Role", keep: true, value: (r) => r.label,
      cell: (r) => (
        <Link href={`${HERE}?role=${r.code}`} aria-current={r.code === role.code ? "true" : undefined} data-role-link={r.code} className="font-semibold">
          {r.label}
        </Link>
      ),
    },
    { key: "reads", label: "Reads", width: "9.5rem", value: (r) => reachLine(r) },
    { key: "people", label: "People", width: "4.5rem", num: true, keep: true, value: (r) => count(r) },
  ];
  const fold = (key: string, title: string, rows: RoleRow[]) => ({
    key, open: true, rows,
    head: <h3 className="text-[length:var(--text-title-small)] font-semibold">{title} <span className="text-[var(--ink-muted)]">{rows.length}</span></h3>,
  });
  const ordered = all;
  return (
    <div className="grid items-start gap-[var(--space-4)] lg:grid-cols-[minmax(26rem,2fr)_minmax(0,3fr)]">
      <nav aria-label="Roles" className="grid gap-[var(--space-3)]">
        <DataTable
          label="Roles"
          columns={columns}
          rows={ordered}
          rowKey={(r) => r.code}
          selected={(r) => r.code === role.code}
          folds={[
            fold("school", "Whole school", all.filter((r) => !readsOwnClasses(r) && reachLine(r) === "Whole school")),
            fold("some", "Part of the school", all.filter((r) => !readsOwnClasses(r) && reachLine(r) !== "Whole school")),
            fold("class", "Their own classes", all.filter(readsOwnClasses)),
          ].filter((f) => f.rows.length)}
          more={{ page: 1, href: () => HERE }}
          limit={ordered.length}
        />
        <NewRole copyFrom={all.map((r) => ({ code: r.code, label: r.label }))} />
      </nav>
      <RoleEditor
        key={role.code}
        role={role}
        mine={!owner && !!me && holders.some((p) => p.id === me)}
        ownerOnly={ownerOnly}
        vocab={vocab}
        holders={holders.map((p) => ({ staff: p.id, role: role.code, text: p.name, end: !ownerOnly && !isClassRole(role.scope) && p.main !== role.code && p.granted.includes(role.code), note: p.main === role.code && !p.granted.includes(role.code) ? "screens only" : undefined }))}
        addable={isClassRole(role.scope) || ownerOnly ? null : there.filter((p) => p.id !== me && !p.codes.includes(role.code)).map((p) => ({ value: p.id, label: p.name, why: role.rights.some((x) => sensitive.has(x)) }))}
      />
    </div>
  );
}

function PeopleTab({ there, open }: { there: Person[]; open?: string }) {
  const columns: Column<Person>[] = [
    {
      key: "person",
      label: "Person and roles",
      keep: true,
      value: (p) => p.name,
      // the name and the chips share the cell, as the drawing's line "Karthik R.  Office"
      cell: (p) => (
        <>
          {p.name}{" "}
          {p.roles.length ? (
            p.codes.map((c, i) => (
              <span key={c}>
                <span className="b-gchip">{p.roles[i]}</span>
                {c === p.main && !p.granted.includes(c) ? <span className={MUTED}> main role · screens only </span> : null}
              </span>
            ))
          ) : (
            <span className="b-gchip" data-no-role>
              No role: sees only Help
            </span>
          )}
        </>
      ),
    },
    { key: "classes", label: "Classes (from Staff and classes)", keep: true, value: (p) => p.classes || "—" },
    { key: "open", label: "", width: "4rem", keep: true, value: () => "", cell: (p) => <Link href={`${HERE}?tab=people&person=${p.id}`} aria-label={`Open ${p.name}`}>Open</Link> },
  ];
  if (!there.length) return <EmptyState>Nobody has a sign-in yet.</EmptyState>;
  return <DataTable label="People and their roles" columns={columns} rows={[...there].sort((a, b) => Number(!!a.roles.length) - Number(!!b.roles.length) || a.name.localeCompare(b.name))} rowKey={(p) => p.id} selected={(p) => p.id === open} more={{ page: 1, href: () => `${HERE}?tab=people` }} limit={200} />;
}

type GridRow = { key: string; label: string; sensitive?: boolean; cell: (r: RoleRow) => { on: boolean } | { words: string } };

function GridTab({ all, vocab }: { all: RoleRow[]; vocab: Awaited<ReturnType<typeof rightsVocabulary>> }) {
  const rows: GridRow[] = [
    ...vocab.map((v) => ({ key: v.code, label: v.label, sensitive: v.sensitive, cell: (r: RoleRow) => ({ on: r.rights.includes(v.code) }) })),
    ...CHOICES.map((c) => ({ key: `reach-${c.id}`, label: c.label, cell: (r: RoleRow) => ({ words: REACH_WORDS[choiceValue(r.effective, c.id)] }) })),
  ];
  const columns: Column<GridRow>[] = [
    {
      key: "what",
      label: "What",
      keep: true,
      value: (g) => g.label,
      cell: (g) => (
        <>
          {g.label}
          {g.sensitive ? (
            <>
              {" "}
              <span className="b-gchip" data-sensitive>
                Sensitive
              </span>
            </>
          ) : null}
        </>
      ),
    },
    ...all.map((r) => ({
      key: r.code,
      label: r.label,
      keep: true,
      value: (g: GridRow) => ("on" in g.cell(r) ? ((g.cell(r) as { on: boolean }).on ? "On" : "Off") : (g.cell(r) as { words: string }).words),
      cell: (g: GridRow) => {
        const c = g.cell(r);
        return "on" in c ? (
          <span data-role={r.code} role="checkbox" aria-checked={c.on} aria-readonly="true">
            {c.on ? "On" : "Off"}
          </span>
        ) : (
          <span data-role={r.code}>{c.words}</span>
        );
      },
    })),
  ];
  return <DataTable label="Every role at once" columns={columns} rows={rows} rowKey={(g) => g.key} more={{ page: 1, href: () => `${HERE}?tab=grid` }} limit={rows.length} />;
}

function ChangesTab({ rows, page }: { rows: Change[]; page: number }) {
  const columns: Column<Change>[] = [
    { key: "role", label: "Role", width: "10rem", keep: true, value: (c) => c.role },
    { key: "what", label: "What changed", keep: true, value: (c) => c.what },
    { key: "reason", label: "Why", value: (c) => c.reason },
    { key: "who", label: "Who", width: "9rem", keep: true, value: (c) => c.who },
    { key: "when", label: "When", width: "10rem", keep: true, value: (c) => c.when },
  ];
  if (!rows.length) return <EmptyState>No role has been changed yet.</EmptyState>;
  return (
    <>
      <p className={MUTED}>Every change is kept, with who made it and why. Nothing here can be edited.</p>
      <DataTable label="Changes to roles" columns={columns} rows={rows.slice((page - 1) * 10, page * 10)} rowKey={(c) => c.id} more={{ page, of: rows.length, href: (p: number) => (p > 1 ? `${HERE}?tab=changes&page=${p}` : `${HERE}?tab=changes`) }} />
    </>
  );
}
