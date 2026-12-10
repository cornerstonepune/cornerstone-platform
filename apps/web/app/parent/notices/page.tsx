import { NoticeLine } from "@/components/notice-line";
import { ParentCard, ParentFrame, ParentHead } from "@/components/parent-frame";
import { grades } from "@/lib/queries";
import { parentPage } from "@/lib/parent-session";
import { parentNotices } from "../data";

// SO-parent-console, /parent/notices (ADR 0193; one kit, ADR 0213 B4): everything the school has told this family that still shows, events
// first by day, then news. A page under Home, not a tab: the current tab is Home.
export default async function ParentNoticesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const me = await parentPage();
  const [rows, g] = await Promise.all([parentNotices(me.id), grades()]);
  return (
    <ParentFrame me={me} child={q.child} trail={[["From the school"]]}>
      <ParentHead title="From the school" line="Events, holidays and news for your family." />
      <ParentCard title="Notices" className="max-w-180">
        {rows.length === 0 ? (
          <p className="text-[var(--ink-muted)]">Nothing new from the school. Events, holidays and news show here as the school posts them.</p>
        ) : (
          <ul className="grid gap-[var(--space-4)]">
            {rows.map((n) => (
              <NoticeLine key={n.id} n={n} full grade={g.name} />
            ))}
          </ul>
        )}
      </ParentCard>
    </ParentFrame>
  );
}
