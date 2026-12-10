import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { StatTiles, type Stat } from "@/components/stat-tile";
import { mayUse } from "@/lib/access";
import { myRights } from "@/lib/rights";
import { requireStaff } from "@/lib/auth";
import { screenHref } from "@/lib/built";
import { maySetMoneyRules } from "@/lib/money-rules";
import { namesMayShow, setupCounts } from "@/lib/queries-coordinator";
import { familyCounts } from "./families/data";
import { feeCounts } from "../fees/data";
import { changedLately, setupOverview } from "@/lib/setup-overview";
import type { Column } from "@/lib/ux-rules";

const n = (x: number) => x.toLocaleString("en-IN");

type Area = { title: string; holds: string; now: string; href: string; show: boolean };
type Change = { title: string; by: string; at: string };

// Setup (ADR 0213): the pages that change rarely, as one grid, a row per area (what it holds, where it stands now, the way in),
// what waits in set-up as facts beside the title, and the last set-up changes in a second grid. Each count is computed once, in
// lib/queries-coordinator.ts and lib/setup-overview.ts. A row whose screen is not built opens the page that exists (lib/built.ts).
export default async function SetupPage() {
  const me = await requireStaff();
  const rights = await myRights();
  const coordinator = await namesMayShow();
  const [counts, fam, fees, o, changes, money] = await Promise.all([
    coordinator ? setupCounts() : null,
    coordinator ? familyCounts() : null,
    coordinator ? feeCounts() : null,
    setupOverview(me.email),
    coordinator ? changedLately(8) : [],
    maySetMoneyRules(me.email),
  ]);
  const areas: Area[] = [
    { title: "Staff", holds: "Who works here, their role and the grants they hold", now: counts ? `${n(counts.staff)} staff · ${n(counts.grantsOpen)} grants open` : "", href: screenHref("staff") ?? "/setup/staff", show: coordinator && counts !== null },
    { title: "Classes", holds: "Each class, its educator and the children in it", now: counts ? `${n(counts.classes)} classes · ${n(counts.children)} children` : "", href: screenHref("classes") ?? "/setup/classes", show: coordinator && counts !== null },
    { title: "Families", holds: "Each family, its parents, children and both years' grades", now: fam ? `${n(fam.families)} families · ${n(fam.open)} to fix` : "", href: "/setup/families", show: coordinator && fam !== null },
    { title: "Fees", holds: "What each family owes and has paid", now: fees ? `${n(fees.families)} families · ${n(fees.overdue)} overdue` : "", href: "/fees", show: coordinator && fees !== null },
    { title: "Roles and access", holds: "What each role opens, and who holds it", now: "", href: "/setup/roles", show: rights.includes("roles") },
    { title: "Timetable rules", holds: "The rules the timetable keeps when a lesson is placed", now: "", href: "/timetable/rules", show: rights.includes("timetable") },
    { title: "Money rules", holds: "The limits, approvals and categories the school's money follows", now: "", href: "/money/rules", show: money },
    { title: "Catalogue", holds: "Every material the school uses, and the category each files under", now: "", href: "/setup/catalogue", show: true },
    { title: "How it works", holds: "What the site does for you, and what it leaves to you", now: "", href: "/setup/how-it-works", show: true },
    { title: "Blocks gallery", holds: "Every part pages are built from, drawn with sample rows", now: "", href: "/setup/blocks", show: mayUse(me, "blocks", rights) },
  ].filter((a) => a.show);
  const areaCols: Column<Area>[] = [
    { key: "area", label: "Area", value: (a) => a.title, cell: (a) => <b className="font-semibold">{a.title}</b>, width: "12rem" },
    { key: "holds", label: "What it holds", value: (a) => a.holds },
    { key: "now", label: "Now", value: (a) => a.now, width: "16rem" },
    // the way in, worded "Open <area>" (u73 test 12-13, u122, u124 follow these links by name)
    { key: "open", label: "Open", value: (a) => a.href, cell: (a) => <Link href={a.href}>Open {a.title}</Link>, width: "14rem", keep: true },
  ];
  const facts: Stat[] = coordinator
    ? [
        { n: o.waiting.offers, line: "offers of a skill to an activity", tone: o.waiting.offers ? "wait" : "quiet" },
        { n: o.school.teaching, line: `teaching fortnights in ${o.school.year}`, icon: "period" },
      ]
    : [];
  const changeCols: Column<Change>[] = [
    { key: "what", label: "What changed", value: (c) => c.title, width: "34rem" },
    { key: "by", label: "By", value: (c) => c.by, width: "14rem" },
    { key: "at", label: "When", value: (c) => c.at, width: "8rem" },
  ];
  const rows: Change[] = changes;
  return (
    <Screen
      stage="Changed rarely"
      title="Setup"
      purpose="The pages you change rarely: staff, classes, families, roles and the school's rules."
      action={facts.length ? <StatTiles label="Waiting in set-up" stats={facts} /> : undefined}
    >
      <div className="grid gap-[var(--space-6)]">
        <section aria-labelledby="setup-areas" className="grid gap-[var(--space-2)]" data-block="Cards">
          <h2 id="setup-areas" className="text-[length:var(--text-title-section)] font-semibold">Areas</h2>
          <DataTable label="Setup areas" columns={areaCols} rows={areas} rowKey={(a) => a.title} more={{ page: 1, href: () => "/setup" }} limit={50} wide />
        </section>
        {rows.length ? (
          <section aria-labelledby="setup-changes" className="grid gap-[var(--space-2)]">
            <h2 id="setup-changes" className="text-[length:var(--text-title-section)] font-semibold">Changed lately</h2>
            <DataTable label="Changed lately" columns={changeCols} rows={rows} rowKey={(c) => `${c.at}${c.title}`} more={{ page: 1, href: () => "/setup" }} limit={50} />
          </section>
        ) : null}
      </div>
    </Screen>
  );
}
