import { Card } from "@/components/cards";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import { FilterBar } from "@/components/filter-bar";
import { Notice } from "@/components/parts";
import { StatusChip } from "@/components/status-chip";
import { dayWords } from "@/lib/money-claims";
import type { Column } from "@/lib/ux-rules";
import { TellButton } from "./tell-button";
import { inviteText, type InviteCard, type TellFamily } from "./tell";

const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
const waits = (f: TellFamily) => f.kids.some((k) => k.waiting.length);
const hasPlace = (f: TellFamily) => f.kids.some((k) => k.daycare || k.clubs.length);

/** The desk's Tell parents tab (ADR 0280): who has not been told, what each child has in the month, and one WhatsApp button a parent. */
export function TellTab({ families, card, month, today, page, told, places, search, href }: { families: TellFamily[]; card: InviteCard; month: string; today: string; page: number; told: string; places: string; search: string; href: (q: Record<string, string | undefined>) => string }) {
  const name = monthName(month);
  const want = search.toLowerCase();
  const named = (f: TellFamily) => !want || [f.name, ...f.kids.map((k) => k.first), ...f.parents.map((p) => p.first)].some((w) => w.toLowerCase().includes(want));
  const inPlace = families.filter((f) => (!places || (places === "yes" ? hasPlace(f) : places === "wait" ? waits(f) : !hasPlace(f) && !waits(f))) && named(f));
  const rows = inPlace.filter((f) => told === "all" || f.told === (told === "yes"));
  const columns: Column<TellFamily>[] = [
    { key: "family", width: "13rem", label: "Family", keep: true, value: (r) => r.name, cell: (r) => <EntityLink kind="family" id={r.id}>{r.name}</EntityLink> },
    {
      key: "month", width: "20rem", label: `In ${name}`, keep: true, value: (r) => (waits(r) ? "to book" : hasPlace(r) ? "booked" : "nothing yet"),
      cell: (r) => (
        <span className="grid gap-[var(--space-1)]">
          {r.kids.map((k) => (
            <span key={k.id} className="flex flex-wrap items-center gap-[var(--space-1)]">
              <EntityLink kind="child" id={k.id}>{k.first}</EntityLink>
              {k.daycare ? <StatusChip state="approved" words={k.daycare === "parent" ? "Daycare, by parent" : "Daycare"} compact /> : null}
              {k.clubs.map((c) => <StatusChip key={c} state="approved" words={c} compact />)}
              {k.waiting.map((w) => <StatusChip key={w} state="waiting" words={`${w}, not booked yet`} compact />)}
              {!k.daycare && !k.clubs.length && !k.waiting.length ? <span className={MUTED}>nothing yet</span> : null}
            </span>
          ))}
        </span>
      ),
    },
    {
      key: "told", width: "12rem", label: "Link", keep: true, status: true, value: (r) => (r.told ? "sent" : "not sent"),
      cell: (r) => {
        const sent = r.parents.filter((p) => p.link);
        if (!r.parents.length) return <StatusChip state="fixThis" words="No phone on record" compact />;
        if (!sent.length) return <StatusChip state="waiting" words="Not sent" compact />;
        return (
          <span className="grid gap-[var(--space-1)]">
            {sent.map((p) => (
              <span key={p.id} className="flex flex-wrap items-center gap-[var(--space-1)]">
                <StatusChip state={p.opened ? "done" : "spot"} words={p.opened ? `${p.first} opened it` : `${p.first}, made`} compact />
                <span className={MUTED}>{dayWords(p.link!)}</span>
              </span>
            ))}
          </span>
        );
      },
    },
    {
      key: "send", label: "WhatsApp", keep: true, value: (r) => r.parents.map((p) => p.first).join(", "),
      cell: (r) => (
        <span className="flex flex-wrap gap-[var(--space-2)]">
          {r.parents.map((p) => <TellButton key={p.id} href={`/fees/care/invite/${p.id}?month=${month}`} parent={p.first} again={p.link !== null} />)}
        </span>
      ),
    },
  ];
  const sample = (f: TellFamily | undefined) => (f?.parents[0] ? inviteText(card, month, f.parents[0].first, f.kids, "(their own link)") : null);
  const samples = [
    { title: "A child who had daycare or a club last month", text: sample(families.find((f) => waits(f) && f.parents.length)) },
    { title: "Every other family", text: sample(families.find((f) => !waits(f) && f.parents.length)) },
  ].filter((s): s is { title: string; text: string } => s.text !== null);
  const count = (yes: boolean) => inPlace.filter((f) => f.told === yes).length;
  return (
    <section aria-label="Tell parents" className="mb-[var(--space-4)] grid gap-[var(--space-3)]">
      {today > card.closes ? <Notice tone="terracotta">{name} bookings closed on {dayWords(card.closes)}. Parents can look, but only the office can change a booking.</Notice> : null}
      <p>Press a parent&apos;s button: WhatsApp opens with the message and their own link written in. Check it is the school&apos;s WhatsApp, then press send there. Nothing goes out from here.</p>
      <FilterBar
        action="/fees/care"
        keep={{ show: "tell", month }}
        segments={{ name: "told", label: "Link", value: told, options: [{ value: "no", label: "To send", count: count(false), state: "wait" }, { value: "yes", label: "Sent", count: count(true), state: "ok" }, { value: "all", label: "All", count: inPlace.length }] }}
        search={{ name: "q", value: search || undefined, placeholder: "Parent or child" }}
        filters={[{ name: "places", label: name, value: places || undefined, all: "Every family", options: [["wait", "Not booked yet"], ["yes", "Booked"], ["no", "Nothing last month"]] }]}
      />
      {rows.length ? (
        <DataTable label="Families to tell" columns={columns} rows={rows} rowKey={(r) => r.id} tone={(r) => (r.told ? "ok" : "wait")} more={{ page, href: (n: number) => href({ month, told, places: places || undefined, q: search || undefined, page: String(n) }) }} />
      ) : (
        <EmptyState>{told === "no" ? "Every family here has been sent a link." : "No family here."}</EmptyState>
      )}
      <div className="grid items-start gap-[var(--space-3)] md:grid-cols-2">
        {samples.map((s) => (
          <Card key={s.title}>
            <h2 className="mb-[var(--space-2)] text-body font-semibold">{s.title}</h2>
            <p className="whitespace-pre-line">{s.text}</p>
          </Card>
        ))}
      </div>
    </section>
  );
}
