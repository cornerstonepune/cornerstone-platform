import { NotYours } from "@/components/not-yours";
import { requireRight } from "@/lib/rights";
import { DataTable } from "@/components/data-table";
import PlaceLink from "@/components/place-link";
import type { Column } from "@/lib/ux-rules";
import { Tip } from "@/components/tip";
import { ActionLink } from "@/components/ui/action";
import { DetailPanel, parseOpen } from "@/components/detail-panel";
import { EmptyState } from "@/components/empty-state";
import { Screen } from "@/components/app-frame";
import { requireStaff } from "@/lib/auth";
import { arrivedOf } from "@/lib/stock-arrived";
import { dayWords, myClaims } from "@/lib/money-claims";
import { rupees, type Claim } from "@/lib/money-format";
import { chipOf, claimPanel, Standing } from "./claim-panel";

// Money, My claims (CP-80, specs/CP-80/spec.md): every claim the person has filed, newest first, one card each with where it stands in words.
// A row opens in the detail panel (`?open=claim:<id>`): its details, its bill, Withdraw while submitted, Add the bill, File it again. One grid
// that scrolls, never pages (ADR 0213 item 12).
type Q = Record<string, string | undefined>;

const at = (q: Q, change: Q) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...q, ...change })) if (v && k !== "filed" && k !== "said" && k !== "error") p.set(k, v);
  const s = p.toString();
  return s ? `/money?${s}` : "/money";
};

export default async function MyClaims({ searchParams }: { searchParams: Promise<Q> }) {
  const me = await requireStaff();
  if (!(await requireRight("money"))) return <NotYours what="Claims" right />;
  const q = await searchParams;
  const claims = await myClaims(me);
  const chosen = parseOpen(q.open);
  const opened = chosen?.kind === "claim" ? claims?.find((c) => c.id === chosen.id) : undefined;
  const arrived = opened ? await arrivedOf(me, opened) : null;
  const shown = claims ?? [];
  const columns: Column<Claim>[] = [
    { key: "on", width: "8rem", label: "Spent on", keep: true, value: (c) => dayWords(c.spent_on) },
    {
      key: "vendor", width: "14rem", label: "Paid to", keep: true, value: (c) => c.vendor,
      cell: (c) => <PlaceLink href={at(q, { open: `claim:${c.id}` })} scroll={false} data-open-key={`claim:${c.id}`} className="[overflow-wrap:anywhere]">{c.vendor}</PlaceLink>,
    },
    { key: "for", width: "9rem", label: "For", keep: true, value: (c) => c.category },
    {
      key: "stands", label: "Where it stands", keep: true, value: (c) => c.status,
      // a plain "submitted" says nothing its chip does not: the sentence is for a claim with more to say (sent back, approved, paid)
      cell: (c) => (
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-[var(--space-1)]">
          {chipOf(c)}
          {c.status === "submitted" ? null : <span className="text-[var(--ink-muted)] [overflow-wrap:anywhere]"><Standing c={c} /></span>}
        </span>
      ),
    },
    { key: "amount", width: "9rem", label: "Amount", keep: true, num: true, lead: true, value: (c) => rupees(c.amount) },
  ];
  const count = (f: (c: Claim) => boolean) => (claims ?? []).filter(f).length;
  const stats = [
    { id: "waiting", n: count((c) => c.status === "submitted" || c.status === "approved"), line: "waiting" },
    { id: "sent-back", n: count((c) => c.status === "sent back"), line: "sent back", tone: "act" as const },
    { id: "paid", n: count((c) => c.status === "paid"), line: "paid" },
  ].filter((s) => s.n > 0);
  const new_ = (
    <>
      <ActionLink kind="make" primary href="/money/new" data-new-claim>
        New claim
      </ActionLink>
      <ActionLink kind="upload" href="/money/upload">
        Upload claims (.csv)
      </ActionLink>
    </>
  );
  return (
    <Screen stage="Money" title="Claims" purpose="Each claim you filed, and where it stands." action={new_} next={null} panel={<DetailPanel open={opened ? claimPanel(opened, arrived, q.tab) : null} summary={{ title: "My claims", stats }} />}>
      {q.filed ? (
        <p role="status" data-said="filed" className="font-semibold">
          Filed. It is with {opened?.next.includes("founder") ? "a founder" : "your operations lead"}.
        </p>
      ) : null}
      {q.said === "withdrawn" ? (
        <p role="status" data-said="withdrawn" className="font-semibold">
          Withdrawn. It will not go any further.
        </p>
      ) : null}
      {q.error ? (
        <p role="alert" data-error className="text-[var(--state-late)]">
          {q.error}
        </p>
      ) : null}
      {claims === null ? <EmptyState>Your claims could not be read just now. Try again in a minute. <Tip term="claim">Money you spent for the school, with its bill, that the school pays back to you. Your campus&rsquo;s operations lead approves it, then the office pays it.</Tip></EmptyState> : null}
      {claims && !claims.length ? <EmptyState>You have not filed a claim yet. <Tip term="claim">Money you spent for the school, with its bill, that the school pays back to you. Your campus&rsquo;s operations lead approves it, then the office pays it.</Tip> New claim, above, files your first.</EmptyState> : null}
      {shown.length ? (
        <section aria-label="My claims" className="grid gap-[var(--space-2)]" data-claims>
          <p className="m-0 text-[length:var(--text-secondary)] text-[var(--ink-muted)]">
            Newest first. Open one to see its bill and where it stands. <Tip term="claim">Money you spent for the school, with its bill, that the school pays back to you. Your campus&rsquo;s operations lead approves it, then the office pays it.</Tip>
          </p>
          <DataTable
            label="My claims"
            columns={columns}
            rows={shown}
            rowKey={(c) => c.id}
            limit={shown.length}
            more={{ page: 1, href: () => "/money" }}
            selected={(c) => c.id === opened?.id}
            tone={(c) => (c.status === "sent back" ? "act" : undefined)}
            extras={{ attrs: (c) => ({ "data-claim": c.status }) }}
          />
        </section>
      ) : null}
    </Screen>
  );
}
