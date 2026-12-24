import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { Doors, type Door } from "@/components/doors";
import { stockCampuses } from "@/lib/stock-access";
import { myRights } from "@/lib/rights";
import { requireStaff } from "@/lib/auth";
import { screenHref } from "@/lib/built";
import { maySetMoneyRules } from "@/lib/money-rules";
import { namesMayShow, setupCounts } from "@/lib/queries-coordinator";
import { familyCounts } from "./families/data";
import { feeCounts } from "../fees/data";
import { changedLately } from "@/lib/setup-overview";
import type { Column } from "@/lib/ux-rules";

const n = (x: number) => x.toLocaleString("en-IN");

type Area = Omit<Door, "line"> & { holds: string; now: string; show: boolean };
type Change = { title: string; by: string; at: string };

// Setup (ADR 0213): the pages that change rarely, as doors: each area's tile, its name, and where it stands now or what it holds
// (ADR 0279); the last set-up changes are one link away. Each count is computed once, in
// lib/queries-coordinator.ts and lib/setup-overview.ts. A door whose screen is not built opens the page that exists (lib/built.ts).
export default async function SetupPage({ searchParams }: { searchParams: Promise<{ changes?: string }> }) {
  const changesView = (await searchParams).changes === "1";
  const me = await requireStaff();
  const rights = await myRights();
  const coordinator = await namesMayShow();
  const [counts, fam, fees, changes, money, stores] = await Promise.all([
    coordinator ? setupCounts() : null,
    coordinator ? familyCounts() : null,
    coordinator ? feeCounts() : null,
    coordinator && changesView ? changedLately(30) : [],
    maySetMoneyRules(me.email),
    stockCampuses(me.email),
  ]);
  const every: Area[] = [
    { title: "Staff", icon: "educator", area: "teach", holds: "Who works here", now: counts ? `${n(counts.staff)} staff · ${n(counts.grantsOpen)} ${counts.grantsOpen === 1 ? "class or role" : "classes and roles"} held` : "", href: screenHref("staff") ?? "/setup/staff", show: coordinator && counts !== null },
    { title: "Classes", icon: "class", area: "care", holds: "Each class and its children", now: counts ? `${n(counts.classes)} classes · ${n(counts.children - counts.unplaced)} children${counts.unplaced ? ` · ${n(counts.unplaced)} without a class` : ""}` : "", href: screenHref("classes") ?? "/setup/classes", show: coordinator && counts !== null },
    { title: "Families", icon: "parent", area: "care", holds: "Parents, children and grades", now: fam ? `${n(fam.families)} families · ${n(fam.open)} to fix` : "", href: "/setup/families", show: coordinator && fam !== null },
    { title: "Fees", icon: "money", area: "run", holds: "What is owed and paid", now: fees ? `${n(fees.families)} families · ${n(fees.overdue)} overdue` : "", href: "/fees", show: coordinator && fees !== null },
    { title: "Roles and access", icon: "frozen", area: "run", holds: "What each role opens, and who holds it", now: "", href: "/setup/roles", show: rights.includes("roles") },
    // live health (17 Dec 2026) opened by the same right as Roles, and linked from nowhere else: an owner found it only by its address
    { title: "Live health", icon: "history", area: "run", holds: "Uptime, page speed and the database", now: "", href: "/setup/health", show: rights.includes("roles") },
    { title: "Tickets", icon: "tickets", area: "parents", holds: "How fast each kind is answered, and who is told", now: "", href: "/setup/tickets", show: rights.includes("setup") },
    { title: "Reports from staff", icon: "checklist", area: "run", holds: "Bugs, changes and feature requests, in order", now: "", href: "/setup/reports", show: rights.includes("setup") },
    { title: "Timetable rules", icon: "week", area: "teach", holds: "What the timetable keeps to", now: "", href: "/timetable/rules", show: rights.includes("timetable") },
    { title: "Money rules", icon: "claims", area: "run", holds: "Limits, approvals and categories", now: "", href: "/money/rules", show: money },
    { title: "Finance setup", icon: "receipts", area: "run", holds: "Legal entities, and PF, tax and GST for each", now: "", href: "/setup/finance", show: rights.includes("finance") },
    { title: "Documents", icon: "form", area: "papers", holds: "Fee structures, policies and forms", now: "", href: "/setup/documents", show: true },
    { title: "Catalogue", icon: "materials", area: "run", holds: "Every material, and its category", now: "", href: "/setup/catalogue", show: true },
    // Stock is in a person's own menu; a newcomer looks for what is running out here, beside the Catalogue (ADR 0293, 24 Dec)
    { title: "Stock", icon: "stock", area: "run", holds: "What is in the store, running out and to buy", now: "", href: "/stock", show: rights.includes("stock") && !!stores?.length },
    { title: "How it works", icon: "help", area: "run", holds: "What the site does, and what it leaves to you", now: "", href: "/setup/how-it-works", show: true },
  ];
  const areas = every.filter((a) => a.show);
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
      purpose="The pages you change rarely: staff, classes, families, roles and the school's rules."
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
        <section aria-label="Areas" className="grid gap-[var(--space-3)]" data-block="Cards">
          <Doors doors={areas.map((a) => ({ ...a, line: a.now || a.holds }))} />
          {coordinator ? <Link href="/setup?changes=1" className="inline-flex min-h-[var(--tap)] items-center" data-setup-changes>What changed lately</Link> : null}
        </section>
      )}
    </Screen>
  );
}
