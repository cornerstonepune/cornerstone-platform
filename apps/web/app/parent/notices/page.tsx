import { Card } from "@/components/cards";
import { KindTile } from "@/components/kind-tile";
import { NoticeLine } from "@/components/notice-line";
import { ParentFrame } from "@/components/parent-frame";
import { grades } from "@/lib/queries";
import { parentPage } from "@/lib/parent-session";
import { parentNotices } from "../data";

// SO-parent-console, /parent/notices (ADR 0193): everything the school has told this family that still shows, events first by day, then news.
// A plain page in the frame, not a tab: the current tab is Home.
export default async function ParentNoticesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const me = await parentPage();
  const [rows, g] = await Promise.all([parentNotices(me.id), grades()]);
  return (
    <ParentFrame me={me} child={q.child}>
      <h1 className="text-[length:var(--text-title-page)] leading-tight">From the school</h1>
      <p className="text-[var(--ink-muted)]">Events, holidays and news for your family.</p>
      <div className="mt-[var(--space-4)] max-w-160">
        <Card>
          <h2 className="flex items-center gap-[var(--space-2)] text-[length:var(--text-title-small)]">
            <KindTile kind="activity" icon="notices" />
            Notices
          </h2>
          <section aria-label="Notices">
            {rows.length === 0 ? (
              <p className="text-[var(--ink-muted)]">Nothing new from the school.</p>
            ) : (
              <ul className="grid gap-[var(--space-3)]">
                {rows.map((n) => (
                  <NoticeLine key={n.id} n={n} full grade={g.name} />
                ))}
              </ul>
            )}
          </section>
        </Card>
      </div>
    </ParentFrame>
  );
}
