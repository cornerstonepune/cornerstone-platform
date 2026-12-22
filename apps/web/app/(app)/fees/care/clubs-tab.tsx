import { Avatar } from "@/components/avatar";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import Link from "@/components/link";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { WeekStrip } from "@/components/week-strip";
import { dayWords } from "@/lib/money-claims";
import type { Column } from "@/lib/ux-rules";
import { rs } from "../data";
import { joinClub } from "./actions";
import type { ClubPlace, Waiting } from "./data";

const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
const NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthWords = (m: string) => `${NAMES[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
const shift = (m: string, by: number) => {
  const n = Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1 + by;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
};

const COLUMNS: Column<ClubPlace>[] = [
  {
    key: "child", width: "14rem", label: "Child", keep: true, value: (r) => r.name,
    cell: (r) => (
      <span className="flex items-center gap-[var(--space-2)]">
        <Avatar name={r.name} />
        <EntityLink kind="child" id={r.childId}>{r.name}</EntityLink>
      </span>
    ),
  },
  { key: "club", width: "12rem", label: "Club", keep: true, value: (r) => r.club, cell: (r) => <span>{r.club}<span className={`${MUTED} block`}>{r.campus}</span></span> },
  { key: "when", width: "14rem", label: "When", keep: true, value: (r) => r.times, cell: (r) => <WeekStrip days={r.days} words={r.times} said="Meets" /> },
  { key: "fee", width: "6rem", label: "A month", keep: true, num: true, lead: true, value: (r) => r.fee, cell: (r) => rs(r.fee) },
  {
    key: "joined", width: "10rem", label: "Joined", keep: true, value: (r) => `${r.by} ${r.on}`,
    cell: (r) => (
      <span className="flex flex-wrap items-center gap-[var(--space-1)]">
        <StatusChip state={r.by === "parent" ? "spot" : "approved"} words={r.by === "parent" ? "by parent" : "by office"} compact />
        <span className={`${MUTED} block`}>{dayWords(r.on)}</span>
      </span>
    ),
  },
  { key: "until", width: "8rem", label: "Until", keep: true, value: (r) => r.until ?? "", cell: (r) => (r.until ? `stops after ${monthWords(r.until)}` : "until stopped") },
];

/** The desk's Clubs tab (ADR 0248 item 5): every club place covering the month, newest first, who joined it and when. */
export function ClubsTab({ places, waiting, month, page, href }: { places: ClubPlace[]; waiting: Waiting[]; month: string; page: number; href: (q: Record<string, string | undefined>) => string }) {
  return (
    <section aria-label="Clubs" className="mb-[var(--space-4)]">
      <nav aria-label="Month" className={`${MUTED} mb-[var(--space-2)] flex items-center gap-[var(--space-3)]`}>
        <Link href={href({ month: shift(month, -1) })}>Previous month</Link>
        <strong aria-current="page" className="text-[var(--ink)]">{monthWords(month)}</strong>
        <Link href={href({ month: shift(month, 1) })}>Next month</Link>
      </nav>
      {places.length ? (
        <DataTable label="Clubs" columns={COLUMNS} rows={places} rowKey={(r) => `${r.childId}:${r.club}`} more={{ page, href: (n: number) => href({ month, page: String(n) }) }} />
      ) : (
        <EmptyState>No club place for {monthWords(month)}.</EmptyState>
      )}
      {waiting.length ? (
        <section aria-label="Clubs waiting for the parent" className="mt-[var(--space-4)]">
          <h2 className="mb-[var(--space-2)] text-body font-semibold">Waiting for the parent</h2>
          <p className="mb-[var(--space-2)]">Last month&apos;s clubs, marked on the parent&apos;s page. Nothing is joined or charged until the parent presses Join. Press Join here only when the parent has said yes to you.</p>
          <ul className="grid gap-[var(--space-1)]">
            {waiting.map((r) => (
              <li key={r.childId} className="flex flex-wrap items-center gap-[var(--space-2)]">
                <EntityLink kind="child" id={r.childId}>{r.name}</EntityLink>
                {r.clubs.map((c) => (
                  <form key={c.id} action={joinClub} className="flex items-center gap-[var(--space-1)]">
                    <input type="hidden" name="child" value={r.childId} />
                    <input type="hidden" name="club" value={c.id} />
                    <input type="hidden" name="month" value={month} />
                    <StatusChip state="waiting" words={c.name} compact />
                    <Button type="submit" variant="outline" size="sm" aria-label={`Join ${c.name} for ${r.name}`}>Join</Button>
                  </form>
                ))}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </section>
  );
}
