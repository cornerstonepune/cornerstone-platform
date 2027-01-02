import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { stockCampuses } from "@/lib/stock-access";
import { myRights } from "@/lib/rights";
import { requireStaff } from "@/lib/auth";
import { Icon, type IconName } from "@/lib/icons";
import { maySetMoneyRules } from "@/lib/money-rules";
import { namesMayShow, setupCounts } from "@/lib/queries-coordinator";
import { changedLately } from "@/lib/setup-overview";
import type { Column } from "@/lib/ux-rules";

const n = (x: number) => x.toLocaleString("en-IN");

type Area = { title: string; href: string; holds: string; show: boolean };
type Part = { title: string; icon: IconName; areas: readonly Area[] };
type Change = { title: string; by: string; at: string };

// School setup (ADR 0321): what is set a few times a year, in its parts: who works here, the classes, the money rules, supplies, the console itself. Each
// page says where it stands now or what it holds. What is used on a normal day (families, fees, documents) has its own line of the menu and is not here again.
// The last set-up changes are one link away.
export default async function SetupPage({ searchParams }: { searchParams: Promise<{ changes?: string }> }) {
  const changesView = (await searchParams).changes === "1";
  const me = await requireStaff();
  const rights = await myRights();
  const coordinator = await namesMayShow();
  const [counts, changes, money, stores] = await Promise.all([
    coordinator ? setupCounts() : null,
    coordinator && changesView ? changedLately(30) : [],
    maySetMoneyRules(me.email),
    stockCampuses(me.email),
  ]);
  const every: Part[] = [
    {
      title: "People who work here",
      icon: "educator",
      areas: [
        { title: "Staff", href: "/setup/staff", holds: counts ? `${n(counts.staff)} staff, their phones, classes and sign-in` : "", show: coordinator && counts !== null },
        { title: "Roles and access", href: "/setup/roles", holds: "What each role can see and do", show: rights.includes("roles") },
        { title: "1:1s", href: "/staff/one-to-one", holds: "Notes from one-to-one talks", show: coordinator && rights.includes("leave") },
      ],
    },
    {
      title: "Classes",
      icon: "class",
      areas: [
        { title: "Classes", href: "/setup/classes", holds: counts ? `${n(counts.classes)} classes, ${n(counts.children - counts.unplaced)} children${counts.unplaced ? `, ${n(counts.unplaced)} without a class` : ""}` : "", show: coordinator && counts !== null },
        { title: "Timetable rules", href: "/timetable/rules", holds: "Periods, breaks and rooms the timetable keeps to", show: rights.includes("timetable") },
      ],
    },
    {
      title: "Money rules",
      icon: "money",
      areas: [
        { title: "Money rules", href: "/money/rules", holds: "What may be spent, who approves it, and the names costs are filed under", show: money },
        { title: "Daycare and bus prices", href: "/setup/care", holds: "What an hour of daycare costs, when parents can book, and the bus routes", show: coordinator && (rights.includes("care") || rights.includes("fees")) },
        { title: "Finance setup", href: "/setup/finance", holds: "Which company bills what, and its GST, PF and tax", show: rights.includes("finance") },
      ],
    },
    {
      title: "Supplies",
      icon: "materials",
      areas: [
        { title: "Catalogue", href: "/setup/catalogue", holds: "Every material, and what it is for", show: true },
        // Stock is in a person's own menu; a newcomer looks for what is running out here, beside the Catalogue (ADR 0293, 24 Dec)
        { title: "Stock", href: "/stock", holds: "What is on the shelf, running out and to buy", show: rights.includes("stock") && !!stores?.length },
      ],
    },
    {
      title: "The console",
      icon: "setup",
      areas: [
        { title: "Tickets", href: "/setup/tickets", holds: "How soon a parent is answered, and who is told", show: rights.includes("setup") },
        { title: "Reports from staff", href: "/setup/reports", holds: "What staff told us is broken or missing", show: rights.includes("setup") },
        // live health (17 Dec 2026) opened by the same right as Roles, and linked from nowhere else: an owner found it only by its address
        { title: "Live health", href: "/setup/health", holds: "Is everything up and quick", show: rights.includes("roles") },
        { title: "What changed lately", href: "/setup?changes=1", holds: "Each change to these pages, by whom and when", show: coordinator },
        { title: "How it works", href: "/setup/how-it-works", holds: "What each part does, and what it leaves to you", show: true },
      ],
    },
  ];
  const parts = every.map((p) => ({ ...p, areas: p.areas.filter((a) => a.show) })).filter((p) => p.areas.length);
  const changeCols: Column<Change>[] = [
    { key: "what", label: "What changed", value: (c) => c.title, width: "34rem" },
    { key: "by", label: "By", value: (c) => c.by, width: "14rem" },
    { key: "at", label: "When", value: (c) => c.at, width: "8rem" },
  ];
  const rows: Change[] = changes;
  return (
    <Screen
      stage=""
      title="School setup"
      purpose="What is set a few times a year. Nothing here is needed on a normal day."
    >
      {/* one list a view: the areas, or (one link away) what changed in them lately */}
      {changesView ? (
        <section aria-labelledby="setup-changes" className="grid gap-[var(--space-2)]">
          <h2 id="setup-changes" className="text-[length:var(--text-title-section)] font-semibold">Changed lately</h2>
          {rows.length ? (
            <DataTable label="Changed lately" columns={changeCols} rows={rows} rowKey={(c) => `${c.at}${c.title}`} more={{ page: 1, href: () => "/setup?changes=1" }} limit={50} />
          ) : (
            <p className="b-muted">Nothing changed in set-up lately.</p>
          )}
          <Link href="/setup" className="inline-flex min-h-[var(--tap)] items-center">Back to the areas</Link>
        </section>
      ) : (
        <section aria-label="Areas" className="grid gap-[var(--space-3)]">
          <div className="b-setup">
            {parts.map((p) => (
              <section key={p.title} aria-label={p.title} className="card">
                <h2>
                  <Icon name={p.icon} size={16} />
                  {p.title}
                </h2>
                <ul>
                  {p.areas.map((a) => (
                    <li key={a.title}>
                      <Link href={a.href} aria-label={`Open ${a.title}`}>
                        <b>{a.title}</b>
                        <span>{a.holds}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </section>
      )}
    </Screen>
  );
}
