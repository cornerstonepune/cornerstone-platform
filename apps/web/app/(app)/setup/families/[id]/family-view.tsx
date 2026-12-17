import { Avatar } from "@/components/avatar";
import { EntityLink } from "@/components/entity-link";
import { DataTable } from "@/components/data-table";
import { StatusChip } from "@/components/status-chip";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";
import { choices, nextYear, oneFamily, type Child, type Parent } from "../data";
import { seeAsParent } from "./actions";
import { AddBirthday } from "./add-birthday";
import { Correct } from "./correct";
import { SignInLink } from "./sign-in-link";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
// the grade's name comes from the `grade` table (data.ts), never written here
const programme = (grade: string | null, campus: string | null, daycare: boolean) => [grade, campus, daycare ? "daycare" : null].filter(Boolean).join(" · ");

export type FamilyRead = NonNullable<Awaited<ReturnType<typeof oneFamily>>>;

/** One family, read for the office: none when the id is not a family this person may see. */
export async function readFamily(id: string, email: string) {
  const next = await nextYear();
  const family = UUID.test(id) ? await oneFamily(id, next, email) : null;
  return family ? { family, next } : null;
}

/** One family's children (this year, next year, corrected in place) and parents: the family page's body, and the Families page's side panel. */
export async function FamilyView({ id, family, next }: { id: string; family: FamilyRead; next: Awaited<ReturnType<typeof nextYear>> }) {
  const options = await choices();
  const label = next?.label ?? "Next year";
  const placed = family.children.filter((c) => c.xg).length;
  const toFix = family.children.length - placed;
  const kids = (n: number) => `${n} ${n === 1 ? "child" : "children"}`;
  const takeaway = `${kids(family.children.length)}. ${toFix ? `${label}'s class is not set for ${toFix === family.children.length ? (toFix === 1 ? "this child" : "any of them") : kids(toFix)}.` : `${label}'s class is set for ${family.children.length === 1 ? "this child" : "each"}.`}`;
  const phones = family.parents.filter((p) => p.phone).length;

  const childColumns: Column<Child>[] = [
    {
      key: "child", label: "Child", keep: true, value: (c) => `${c.first} ${c.last}`,
      cell: (c) => (
        <span className="flex items-center gap-[var(--space-2)]">
          <Avatar name={`${c.first} ${c.last}`} />
          <EntityLink kind="child" id={c.id}>{c.first} {c.last}</EntityLink>
        </span>
      ),
    },
    { key: "now", label: "This year", keep: true, value: (c) => programme(c.ng, c.nc, c.nd) },
    {
      key: "born",
      label: "Birthday",
      keep: true,
      value: (c) => (c.born ? "on record" : "missing"),
      cell: (c) => (c.born ? <StatusChip state="done" words="on record" compact /> : <AddBirthday child={c.id} first={c.first} />),
    },
    {
      key: "joined",
      label: "Joined",
      keep: true,
      value: (c) => `${dateWords(c.joinedOn)} ${c.intake ?? ""}`,
      cell: (c) => (
        <>
          {dateWords(c.joinedOn)} {c.intake ? <StatusChip state="spot" words={c.intake} compact /> : null}
        </>
      ),
    },
    {
      key: "next",
      label: label,
      keep: true,
      value: (c) => programme(c.xg, c.xc, c.xd),
      cell: (c) =>
        c.xg ? (
          <>
            {programme(c.xg, c.xc, c.xd)}{" "}
            {c.xs === "office" ? <StatusChip state="approved" words={`set by office “${c.xnote}”`} compact wrap /> : <StatusChip state="spot" words="proposed by the rule" compact wrap />}{" "}
            <Correct child={c.id} gradeCode={c.xgCode} campusId={c.xcId} daycare={c.xd} options={options} />
          </>
        ) : (
          <StatusChip state="toCheck" words="to fix" compact />
        ),
    },
  ];
  const parentColumns: Column<Parent>[] = [
    { key: "parent", label: "Parent", keep: true, value: (p) => `${p.first} ${p.last}`.trim(),
      cell: (p) => (
        <>
          <EntityLink kind="family" id={id}>{`${p.first} ${p.last}`.trim()}</EntityLink>
          {p.relation ? <span className={`${MUTED} ml-[var(--space-1)]`}>{p.relation}</span> : null}
        </>
      ) },
    { key: "phone", label: "Phone", keep: true, value: (p) => p.phone ?? "—" },
    { key: "email", label: "Email", keep: true, value: (p) => p.email ?? "—" },
    {
      key: "messages",
      label: "Messages",
      keep: true,
      value: (p) => (p.consent ? "yes" : "not asked yet"),
      cell: (p) => <StatusChip state={p.consent ? "approved" : "notYet"} words={p.consent ? "yes" : "not asked yet"} compact />,
    },
    {
      key: "actions",
      keep: true,
      label: "Actions",
      value: (p) => (p.phone ? "See as parent, Copy sign-in link" : ""),
      cell: (p) =>
        p.phone ? (
          <div className="grid gap-2">
            <form action={seeAsParent}>
              <input type="hidden" name="family" value={id} />
              <input type="hidden" name="parent" value={p.id} />
              <button type="submit" className="b-act b-act-sm" aria-label={`See as parent ${p.first}`}>
                See as parent
              </button>
            </form>
            <SignInLink family={id} parent={p.id} first={p.first} />
          </div>
        ) : null,
    },
  ];

  return (
    <>
      <p className="mb-1">
        <strong>{takeaway}</strong>
      </p>
      <p className={`${MUTED} mb-4`}>
        {family.parents.length} {family.parents.length === 1 ? "parent" : "parents"}, {phones} with a phone.
      </p>
      <section aria-label="Children" className="mb-6">
        <h2 className="mb-2 text-body">Children</h2>
        <DataTable label="Children" columns={childColumns} rows={family.children} rowKey={(c) => c.id} limit={Math.max(1, family.children.length)} more={{ page: 1, href: () => "" }} />
      </section>
      <section aria-label="Parents">
        <h2 className="mb-2 text-body">Parents</h2>
        <DataTable label="Parents" columns={parentColumns} rows={family.parents} rowKey={(p) => p.id} limit={Math.max(1, family.parents.length)} more={{ page: 1, href: () => "" }} />
      </section>
    </>
  );
}
