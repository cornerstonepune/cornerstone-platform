import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { StatTiles, type Stat } from "@/components/stat-tile";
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

type Area = { title: string; holds: string; now: string; href: string; show: boolean };
type Change = { title: string; by: string; at: string };

// Setup (ADR 0213): the pages that change rarely, as one grid, a row per area (what it holds, where it stands now, the way in),
// what waits in set-up as facts beside the title, and the last set-up changes in a second grid. Each count is computed once, in
// lib/queries-coordinator.ts and lib/setup-overview.ts. A row whose screen is not built opens the page that exists (lib/built.ts).
export default async function SetupPage({ searchParams }: { searchParams: Promise<{ changes?: string }> }) {
  const changesView = (await searchParams).changes === "1";
  const me = await requireStaff();
  const rights = await myRights();
  const coordinator = await namesMayShow();
  const [counts, fam, fees, changes, money] = await Promise.all([
    coordinator ? setupCounts() : null,
    coordinator ? familyCounts() : null,
    coordinator ? feeCounts() : null,
    coordinator && changesView ? changedLately(30) : [],
    maySetMoneyRules(me.email),
  ]);
  const areas: Area[] = [
    { title: "Staff", holds: "Who works here, their classes and what each may do", now: counts ? `${n(counts.staff)} staff · ${n(counts.grantsOpen)} ${counts.grantsOpen === 1 ? "class or role" : "classes and roles"} held` : "", href: screenHref("staff") ?? "/setup/staff", show: coordinator && counts !== null },
    { title: "Classes", holds: "Each class, its educator and the children in it", now: counts ? `${n(counts.classes)} classes · ${n(counts.children - counts.unplaced)} children${counts.unplaced ? ` · ${n(counts.unplaced)} without a class` : ""}` : "", href: screenHref("classes") ?? "/setup/classes", show: coordinator && counts !== null },
    { title: "Families", holds: "Each family, its parents, children and both years' grades", now: fam ? `${n(fam.families)} families · ${n(fam.open)} to fix` : "", href: "/setup/families", show: coordinator && fam !== null },
    { title: "Fees", holds: "What each family owes and has paid", now: fees ? `${n(fees.families)} families · ${n(fees.overdue)} overdue` : "", href: "/fees", show: coordinator && fees !== null },
    { title: "Roles and access", holds: "What each role opens, and who holds it", now: "", href: "/setup/roles", show: rights.includes("roles") },
    // live health (17 Dec 2026) opened by the same right as Roles, and linked from nowhere else: an owner found it only by its address
    { title: "Live health", holds: "Uptime, page speed and the database's costliest work, from a one-minute pulse", now: "", href: "/setup/health", show: rights.includes("roles") },
    { title: "Tickets", holds: "How long a parent may wait for each level of message, who is told when it is late, and the kinds of ticket", now: "", href: "/setup/tickets", show: rights.includes("setup") },
    { title: "Timetable rules", holds: "The rules the timetable keeps when a lesson is placed", now: "", href: "/timetable/rules", show: rights.includes("timetable") },
    { title: "Money rules", holds: "The limits, approvals and categories the school's money follows", now: "", href: "/money/rules", show: money },
    { title: "Finance setup", holds: "The legal entities, and PF, ESI, tax and GST on or off for each", now: "", href: "/setup/finance", show: rights.includes("finance") },
    { title: "Documents", holds: "The school's documents: fee structures, policies and forms, each with its earlier versions", now: "", href: "/setup/documents", show: true },
    { title: "Catalogue", holds: "Every material the school uses, and the category each files under", now: "", href: "/setup/catalogue", show: true },
    { title: "How it works", holds: "What the site does for you, and what it leaves to you", now: "", href: "/setup/how-it-works", show: true },
  ].filter((a) => a.show);
  const areaCols: Column<Area>[] = [
    { key: "area", label: "Area", value: (a) => a.title, cell: (a) => <b className="font-semibold">{a.title}</b>, width: "10rem" },
    { key: "holds", label: "What it holds", value: (a) => a.holds },
    { key: "now", label: "Now", value: (a) => a.now, width: "16rem" },
    // the way in, worded "Open <area>" (u73 test 12-13, u122, u124 follow these links by name)
    { key: "open", label: "Open", value: (a) => a.href, cell: (a) => <Link href={a.href}>Open {a.title}</Link>, width: "15rem", keep: true },
  ];
  // no facts beside the title: "offers of a skill to an activity" and "teaching fortnights" were curriculum and timetable numbers
  // with nothing to do here (live review 18 Dec); each area's own count is in its row
  const facts: Stat[] = [];
  const changeCols: Column<Change>[] = [
    { key: "what", label: "What changed", value: (c) => c.title, width: "34rem" },
    { key: "by", label: "By", value: (c) => c.by, width: "14rem" },
    { key: "at", label: "When", value: (c) => c.at, width: "8rem" },
  ];
  const rows: Change[] = changes;
  return (
    <Screen
      stage="Changed rarely"
      title="School setup"
      purpose="The pages you change rarely: staff, classes, families, roles and the school's rules."
      action={facts.length ? <StatTiles label="Waiting in set-up" stats={facts} /> : undefined}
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
        <section aria-labelledby="setup-areas" className="grid gap-[var(--space-2)]" data-block="Cards">
          <h2 id="setup-areas" className="text-[length:var(--text-title-section)] font-semibold">Areas</h2>
          <DataTable label="Setup areas" columns={areaCols} rows={areas} rowKey={(a) => a.title} more={{ page: 1, href: () => "/setup" }} limit={50} wide />
          {coordinator ? <Link href="/setup?changes=1" className="inline-flex min-h-[var(--tap)] items-center" data-setup-changes>What changed lately</Link> : null}
        </section>
      )}
    </Screen>
  );
}
