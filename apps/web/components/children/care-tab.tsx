import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { Icon } from "@/lib/icons";
import { answerWords, named, staffForm, type Answers, type Part, type StaffRow } from "@/lib/joining-form";
import type { Column } from "@/lib/ux-rules";

const SEEN: Record<Part["seen"], string | null> = { everyday: null, growing: "Class educator, coordinators, heads", family: "Office, coordinators, heads" };
const when = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

type Contact = { n: number; name: string; relation: string; phone: string };
type Change = { at: string; by: string; what: string };

/** The child page's Care tab (ADR 0229): what the parents wrote in the joining form, as the person reading may see it
 *  (`public.joining_form_of` leaves out each part their rights do not reach, and logs the read): an allergy banner first,
 *  then the emergency contacts to call in order, each part's answers, and every change, who and when. */
export async function CareTab({ child, first, actor }: { child: string; first: string; actor: string }) {
  const { questions, rows } = await staffForm(child, actor);
  const parts = questions?.parts ?? [];
  const saves = rows.filter((r): r is StaffRow & { part: string; answers: Answers } => r.kind === "part" && !!r.part && !!r.answers);
  if (!saves.length) {
    return <EmptyState>No joining form from the family yet. The office asks for it from Families; what the parents write shows here.</EmptyState>;
  }
  const now = new Map(saves.map((r) => [r.part, r])); // oldest first, so the last save of each part wins
  const a = (part: string) => now.get(part)?.answers ?? {};
  const health = a("health");
  const food = [...(Array.isArray(health.food_avoid) ? health.food_avoid : []), ...(typeof health.food_other === "string" && health.food_other ? [health.food_other] : [])];
  const allergic = health.allergic === true || food.length > 0;
  const c = a("contacts");
  const contacts: Contact[] = [1, 2, 3]
    .map((n) => ({ n, name: String(c[`c${n}_name`] ?? ""), relation: String(c[`c${n}_relation`] ?? ""), phone: String(c[`c${n}_phone`] ?? "") }))
    .filter((x) => x.name || x.phone);
  const signed = rows.filter((r) => r.kind === "sign").at(-1);

  // every save, with the questions whose answer it changed (a part's first save: "filled")
  const label = (p: Part | undefined, key: string) => named(p?.questions.find((q) => q.key === key)?.label ?? key, first);
  const prev = new Map<string, Answers>();
  const changes: Change[] = rows.map((r) => {
    if (r.kind === "sign") return { at: r.saved_at, by: r.saved_by ?? "A parent", what: "Signed the form" };
    const p = parts.find((x) => x.code === r.part);
    const before = prev.get(r.part!);
    const after = r.answers ?? {};
    prev.set(r.part!, after);
    const title = named(p?.title ?? r.part ?? "", first);
    if (!before) return { at: r.saved_at, by: r.saved_by ?? "A parent", what: `${title}: filled` };
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    return { at: r.saved_at, by: r.saved_by ?? "A parent", what: `${title}: ${keys.map((k) => label(p, k)).join("; ")}` };
  }).reverse();

  const contactCols: Column<Contact>[] = [
    { key: "n", label: "#", num: true, value: (x) => x.n },
    { key: "name", label: "Name", keep: true, value: (x) => x.name },
    { key: "relation", label: "Relation", value: (x) => x.relation },
    { key: "phone", label: "Phone", keep: true, value: (x) => x.phone, cell: (x) => <a href={`tel:${x.phone.replace(/[^0-9+]/g, "")}`} className="num inline-flex min-h-[var(--tap)] items-center gap-[var(--space-1)] underline">{x.phone}</a> },
  ];
  const changeCols: Column<Change>[] = [
    { key: "at", label: "When", keep: true, value: (x) => when(x.at) },
    { key: "by", label: "Who", value: (x) => x.by },
    { key: "what", label: "What changed", keep: true, value: (x) => x.what },
  ];

  return (
    <div className="grid gap-[var(--space-4)]" data-care>
      {allergic ? (
        <div role="note" data-allergy className="flex flex-wrap items-center gap-[var(--space-3)] rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--state-late-bg)] px-[var(--space-4)] py-[var(--space-3)] shadow-[inset_var(--space-1)_0_0_var(--state-late)]">
          <span className="text-[var(--state-late)]"><Icon name="fix-this" size={20} /></span>
          <div className="grid min-w-0 flex-1 gap-[var(--space-1)]">
            <strong className="text-[length:var(--text-title-section)]">{food.length ? `Must not eat: ${food.join(", ")}` : "Has an allergy"}</strong>
            {typeof health.allergy === "string" && health.allergy ? <span>{health.allergy}</span> : null}
          </div>
          <span className="b-caption">From the parents, {when(now.get("health")!.saved_at)}</span>
        </div>
      ) : null}
      {contacts.length ? (
        <section aria-label="Emergency contacts" className="grid gap-[var(--space-2)]">
          <h3 className="text-body font-semibold">Emergency contacts <span className="b-caption">call in this order</span></h3>
          <DataTable<Contact> label="Emergency contacts" columns={contactCols} rows={contacts} rowKey={(x) => String(x.n)} limit={3} more={{ page: 1, href: () => "" }} />
        </section>
      ) : null}
      {parts.filter((p) => p.code !== "contacts" && now.has(p.code)).map((p) => {
        const ans = a(p.code);
        const shown = p.questions.filter((q) => answerWords(ans[q.key]) !== null);
        return (
          <section key={p.code} aria-label={named(p.title, first)} className="grid gap-[var(--space-2)]">
            <h3 className="flex flex-wrap items-center gap-[var(--space-2)] text-body font-semibold">
              {named(p.title, first)}
              {SEEN[p.seen] ? <span className="b-caption inline-flex items-center gap-[var(--space-1)]"><Icon name="frozen" size={12} />{SEEN[p.seen]}</span> : null}
            </h3>
            <dl className="grid max-w-180 grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-[var(--space-4)]">
              {shown.map((q) => (
                <div key={q.key} className="contents">
                  <dt className="border-b border-[var(--line)] py-[var(--space-2)] text-[var(--ink-muted)]">{named(q.label, first)}</dt>
                  <dd className="border-b border-[var(--line)] py-[var(--space-2)]">{answerWords(ans[q.key])}</dd>
                </div>
              ))}
            </dl>
          </section>
        );
      })}
      <section aria-label="Changes" className="grid gap-[var(--space-2)]">
        <h3 className="text-body font-semibold">Changes {signed ? <span className="b-caption">signed by {signed.saved_by} on {when(signed.saved_at)}</span> : <span className="b-caption">not signed yet</span>}</h3>
        <DataTable<Change> label="Changes to the joining form" columns={changeCols} rows={changes} rowKey={(x) => `${x.at}${x.what}`} limit={Math.max(1, changes.length)} more={{ page: 1, href: () => "" }} />
      </section>
    </div>
  );
}
