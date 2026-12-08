import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { StatusChip } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";
import { choices, nextYear, oneFamily, type Child, type Parent } from "../data";
import { seeAsParent } from "./actions";
import { Correct } from "./correct";
import { SignInLink } from "./sign-in-link";

type Props = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
// the grade's name comes from the `grade` table (data.ts), never written here
const programme = (grade: string | null, campus: string | null, daycare: boolean) => [grade, campus, daycare ? "daycare" : null].filter(Boolean).join(" · ");

// One family (docs/loop/notes/school-os.md §2, SO-family): its children with this year's and next year's programme, and its parents. Office only.
export default async function FamilyPage({ params }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Families" />;
  const { id } = await params;
  const next = await nextYear();
  const family = UUID.test(id) ? await oneFamily(id, next, me.email) : null;
  if (!family) return <NotYours what="Families" />;
  const options = await choices();
  const label = next?.label ?? "Next year";
  const placed = family.children.filter((c) => c.xg).length;
  const toFix = family.children.length - placed;
  const takeaway = `${family.children.length} children; next year proposed for ${placed}, ${toFix ? `${toFix} to fix` : "nothing to fix"}.`;
  const phones = family.parents.filter((p) => p.phone).length;

  const childColumns: Column<Child>[] = [
    { key: "child", label: "Child", keep: true, value: (c) => `${c.first} ${c.last}` },
    { key: "now", label: "This year", keep: true, value: (c) => programme(c.ng, c.nc, c.nd) },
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
            {c.xs === "office" ? <StatusChip state="approved" words={`set by office “${c.xnote}”`} compact wrap /> : <StatusChip state="spot" words="proposed by the rule" compact />}
          </>
        ) : (
          <StatusChip state="toCheck" words="to fix" compact />
        ),
    },
    {
      key: "act",
      label: "Correct",
      keep: true,
      value: (c) => (c.xg ? "Correct" : ""),
      cell: (c) => (c.xg ? <Correct child={c.id} gradeCode={c.xgCode} campusId={c.xcId} daycare={c.xd} options={options} /> : null),
    },
  ];
  const parentColumns: Column<Parent>[] = [
    { key: "parent", label: "Parent", keep: true, value: (p) => `${p.first} ${p.last}`.trim() },
    { key: "relation", label: "Relation", keep: true, value: (p) => p.relation },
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
      key: "see",
      keep: true,
      label: "See as parent",
      value: (p) => (p.phone ? "See as parent" : ""),
      cell: (p) =>
        p.phone ? (
          <form action={seeAsParent}>
            <input type="hidden" name="family" value={id} />
            <input type="hidden" name="parent" value={p.id} />
            <button type="submit" className="b-btn" aria-label={`See as parent ${p.first}`}>
              See as parent
            </button>
          </form>
        ) : null,
    },
    {
      key: "link",
      keep: true,
      label: "Sign-in link",
      value: (p) => (p.phone ? "Copy sign-in link" : ""),
      cell: (p) => (p.phone ? <SignInLink family={id} parent={p.id} first={p.first} /> : null),
    },
  ];

  return (
    <Screen stage="Families" title={family.heading} purpose="One family: its children and its parents.">
      <p className="mb-2">
        <Link href="/setup/families">← Families</Link>
      </p>
      <p className="mb-1">
        <strong>{takeaway}</strong>
      </p>
      <p className={`${MUTED} mb-4`}>
        {family.parents.length} parents, {phones} with a phone.
      </p>
      <section aria-label="Children" className="mb-6">
        <h2 className="mb-2 text-body">Children</h2>
        <DataTable label="Children" columns={childColumns} rows={family.children} rowKey={(c) => c.id} limit={Math.max(1, family.children.length)} more={{ page: 1, href: () => "" }} />
      </section>
      <section aria-label="Parents">
        <h2 className="mb-2 text-body">Parents</h2>
        <DataTable label="Parents" columns={parentColumns} rows={family.parents} rowKey={(p) => p.id} limit={Math.max(1, family.parents.length)} more={{ page: 1, href: () => "" }} />
      </section>
    </Screen>
  );
}
