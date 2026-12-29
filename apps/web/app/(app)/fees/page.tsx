import { RollLine } from "@/components/roll-line";
import { feeRoll, schoolRoll } from "@/lib/roll";
import { requireRight } from "@/lib/rights";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { GradeChip } from "@/components/grade-chip";
import { FilterBar } from "@/components/filter-bar";
import Link from "@/components/link";
import PlaceLink from "@/components/place-link";
import { EntityLink } from "@/components/entity-link";
import { NotYours } from "@/components/not-yours";
import { ShareBar, shareTone } from "@/components/share-bar";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip, type State } from "@/components/status-chip";
import { ActionButton, ActionLink } from "@/components/ui/action";
import { Button } from "@/components/ui/button";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import { SERVICE_WORDS } from "@/lib/fee-services";
import { figure } from "@/lib/figures";
import { AGES, classOptions, cutOn, feeFamilies, feeLines, feeSummary, gradeTable, needCheck, newestPlan, planYears, dmy, recorded, reminder, rs, serviceCounts, todayText, type Cut, type FeeLine, type GradeRow, type Status } from "./data";
import { oneAccount } from "./[family]/data";
import { FeeDrawer } from "./drawer";
import { Balance, ServiceTags } from "./service";
import { ReceiptSend } from "./receipts/send-icons";
import { emailOn, emailWaiting, emailWords, one } from "./receipts/data";
import { Notice } from "@/components/parts";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/fees";
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
const STATUSES = ["overdue", "soon", "ok", "full"] as const;
const MOST = 15;
/** On a phone each family is a card, so fewer show at once (page under 4 phone screens, ADR 0213); the rest are one tag or "show all" away. */
const PHONE = 8;
const person = (first: string | null, last: string | null) => [first, last].filter(Boolean).join(" ");
const families = (n: number) => `${n} ${n === 1 ? "family" : "families"}`;
/** ₹ 1.83 cr, ₹ 4.50 L, ₹ 12,345: the stat tile's short money. */
const short = (v: string) => {
  const n = Number(v);
  const lakh = (n / 1e5).toFixed(2);
  return n >= 1e7 || lakh === "100.00" ? `₹ ${(n / 1e7).toFixed(2)} cr` : n >= 1e5 ? `₹ ${lakh} L` : `₹ ${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
};
const AGE_WORDS: Record<(typeof AGES)[number], string> = { "30": "0–30 days late", "60": "31–60 days late", "90": "61–90 days late", "90+": "Over 90 days late" };
/** Whole rupees, a step's share is summed whole; "–" for nothing. */
const whole = (n: number) => (Math.round(n) === 0 ? "–" : rs(Math.round(n)));
const percent = (collected: number, billed: number) => (billed ? `${((collected / billed) * 100).toFixed(1)}%` : "–");
/** The band of a % collected cell, from the figure as it is shown (one decimal). */
const bandOf = (collected: number, billed: number) => (billed ? shareTone(Math.round((collected / billed) * 1000) / 10) : undefined);
/** How many whole days from one date to another (YYYY-MM-DD). */
const between = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const daysWord = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const href = (p: Record<string, string | undefined>) => {
  const s = new URLSearchParams(Object.entries(p).flatMap(([k, v]) => (v ? [[k, v]] : [])));
  return s.size ? `${HERE}?${s}` : HERE;
};

// Fee desk v2 (SO-fee-desk, ADR 0151): every family's fees for a year with a red / amber / green status, filtered by it, and a payment recorded from the family's drawer. Office only.
export default async function FeesPage({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Fees" />;
  if (!(await requireRight("fees"))) return <NotYours what="Fees" right />;
  const q = await searchParams;
  const [plan, years] = await Promise.all([newestPlan(q.year), planYears()]);
  if (!plan) return <Screen stage="" title="Fees" purpose="Every family's fees, overdue first."><EmptyState>No fee plan is set up yet.</EmptyState></Screen>;
  const status = q.status === "check" ? "check" : STATUSES.find((s) => s === q.status);
  // one list per view (ADR 0213 amendment): the families, or the grades' money (ADR 0176) on its own
  const view = q.view === "grades" ? "grades" : undefined;
  const year = q.year === plan.label ? plan.label : undefined;
  const drawer = q.drawer === "new" || UUID.test(q.drawer ?? "") ? q.drawer : undefined;
  // the drawer's own reads start now, beside the list's, not after it (17 Dec: a cold Details open waited on both in turn)
  const early = drawer && drawer !== "new" ? Promise.all([oneAccount(drawer, me.email, plan.label), reminder(drawer, me.email)] as const) : undefined;
  early?.catch(() => undefined); // awaited (and its failure shown) by the drawer; this only stops an unawaited rejection if the page fails first
  // a receipt opened in place, at its family (Nimish 18 Dec: no page of its own); /fees/receipts?r= opens the same
  const opened = drawer && drawer !== "new" && q.receipt ? one(q.receipt.slice(0, 40), me.email) : null;
  const services = await serviceCounts(plan);
  const service = services.find((s) => s.service === q.service)?.service;
  const [grades, classes, fams, day, done, checks] = await Promise.all([
    gradeTable(plan, service),
    classOptions(plan),
    drawer ? feeFamilies(plan) : [],
    todayText(),
    q.done && UUID.test(q.done) ? recorded(q.done) : null,
    needCheck(),
  ]);
  const cut: Cut = {
    grade: grades.rows.find((g) => g.code === q.grade)?.code ?? undefined,
    klass: classes.find((c) => c.id === q.class)?.id,
    age: AGES.find((a) => a === q.age),
    joining: q.joining === "new" ? "new" : undefined,
    service,
  };
  const [all, found, roll, feesRoll] = await Promise.all([feeSummary(plan, cut), feeLines(plan, q.q ?? "", me.email, cut), schoolRoll(), feeRoll(plan.id)]);
  const rcpt = opened ? await opened : null;
  // Email on a receipt shows the email as it would go before anything is queued (Nimish 18 Dec): who, subject, words, PDF
  const check = rcpt && q.preview === "email"
    ? await Promise.all([emailWaiting(rcpt.no), emailOn()]).then(async ([waiting, on]) => ({ waiting, on, words: await emailWords(rcpt.no, waiting[0]?.first ?? "parent") }))
    : undefined;
  const receipt = rcpt && rcpt.link.family === drawer ? { r: rcpt, said: q.said?.slice(0, 300), check } : undefined;
  const count = (s: Status) => found.filter((r) => r.status === s).length;
  const checked = new Set(checks.map((c) => c.id));
  const order = (r: FeeLine) => STATUSES.indexOf(r.status);
  // most pressing first; at most MOST rows unless asked (page under 2.5 screens): a long list is cut by its tags, not scrolled
  const list = (status === "check" ? found.filter((r) => checked.has(r.id)) : status ? found.filter((r) => r.status === status) : found)
    .map((r, i) => [r, i] as const).sort(([a, i], [b, j]) => order(a) - order(b) || i - j).map(([r]) => r);
  const every = Boolean(q.rows === "all" || q.q || drawer);
  const shown = every ? list : list.slice(0, MOST);
  const hidden = list.length - shown.length;

  const narrowed = Boolean(cutOn(cut) || service);
  const verdict = all.late
    ? `${families(all.late)} ${all.late === 1 ? "is" : "are"} overdue: ${rs(all.lateSum)} past its date.`
    : all.soon && all.soonOn
      ? `No family is overdue. ${families(all.soon)} owe${all.soon === 1 ? "s" : ""} ${rs(all.soonSum)} by ${dmy(all.soonOn)}.`
      : "No family is overdue.";
  // the year on screen is not all a family owes: what is past its date in another year has its own tile, a year at a time (24 Dec),
  // read as that year's own page reads it, so the tile and the page it opens say one figure (ADR 0330)
  const otherYears = (await Promise.all(years.filter((y) => y !== plan.label).sort().map(async (y) => {
    const other = await newestPlan(y);
    const s = other && (await feeSummary(other, { ...cut, klass: undefined }));
    return s && s.late ? [{ year: y, families: s.late, sum: s.lateSum }] : [];
  }))).flat();
  const keep = { q: q.q, status, year, grade: cut.grade, class: cut.klass, age: cut.age, joining: cut.joining, view, service };
  const total: GradeRow = {
    code: null, name: "Total", children: grades.rows.reduce((n, g) => n + g.children, 0), billed: grades.owed, collected: grades.paid, overdue: grades.rows.reduce((n, g) => n + g.overdue, 0),
    ages: [0, 1, 2, 3].map((i) => grades.rows.reduce((n, g) => n + g.ages[i], 0)) as GradeRow["ages"],
  };
  // one line says where to look (ADR 0176 item 3): the lowest % collected of the grades billed above 0, the most overdue
  const billedGrades = grades.rows.filter((g) => g.code && g.billed > 0);
  const lowest = billedGrades.reduce<GradeRow | undefined>((m, g) => (!m || g.collected / g.billed < m.collected / m.billed ? g : m), undefined);
  const worst = grades.rows.reduce<GradeRow | undefined>((m, g) => (g.code && g.overdue > 0 && (!m || g.overdue > m.overdue) ? g : m), undefined);
  const rowsBilled = grades.rows.reduce((n, g) => n + g.billed, 0), rowsCollected = grades.rows.reduce((n, g) => n + g.collected, 0);
  const calm = !worst && billedGrades.every((g) => g.collected / g.billed >= rowsCollected / rowsBilled);
  const takeaway = calm || !lowest ? "No grade stands out." : `Lowest collected: ${lowest.name}, ${percent(lowest.collected, lowest.billed)} of ${rs(Math.round(lowest.billed))}.${worst ? ` Most overdue: ${worst.name}, ${rs(Math.round(worst.overdue))}.` : ""}`;
  const gradeColumns: Column<GradeRow>[] = [
    // the grade the takeaway names is the line above the table; the chip opens the families of that grade
    { key: "grade", width: "7rem", label: "Grade", keep: true, status: true, value: (g) => g.name, cell: (g) => (
      g.code ? <GradeChip grade={g.code} label={g.name} href={href({ ...keep, view: undefined, grade: g.code, drawer: undefined })} /> : <strong>{g.name}</strong>
    ) },
    { key: "children", width: "5rem", label: "Children", keep: true, num: true, value: (g) => g.children },
    { key: "billed", width: "7rem", label: "Billed", keep: true, num: true, value: (g) => g.billed, cell: (g) => whole(g.billed) },
    {
      key: "collected", width: "7rem", label: "Collected", keep: true, num: true, value: (g) => g.collected,
      cell: (g) => (<>{whole(g.collected)}{g.name === "Total" && grades.credit > 0 ? <span className={`${MUTED} block`}>credit {rs(Math.round(grades.credit))}</span> : null}</>),
    },
    { key: "outstanding", width: "7rem", label: "Outstanding", keep: true, num: true, value: (g) => g.billed - g.collected, cell: (g) => whole(g.billed - g.collected) },
    { key: "pct", width: "6rem", label: "% collected", keep: true, num: true, value: (g) => percent(g.collected, g.billed), tone: (g) => bandOf(g.collected, g.billed) },
    { key: "overdue", width: "7rem", label: "Overdue", keep: true, num: true, value: (g) => g.overdue, cell: (g) => whole(g.overdue), tone: (g) => (Math.round(g.overdue) === 0 ? undefined : g.ages.slice(1).some((n) => Math.round(n) > 0) ? "act" : "wait") },
    ...(["0–30 days", "31–60", "61–90", "Over 90"] as const).map((label, i): Column<GradeRow> => ({
      key: `age${i}`, width: "6rem", label, keep: true, num: true, value: (g) => g.ages[i], cell: (g) => whole(g.ages[i]), tone: (g) => (Math.round(g.ages[i]) === 0 ? undefined : i === 0 ? "wait" : "act"),
    })),
  ];
  const open = (id: string) => href({ ...keep, drawer: id });
  const columns: Column<FeeLine>[] = [
    {
      // the family and the parent the office knows it by, one under the other; the name opens the Details window (ADR 0185 item 9)
      key: "family", width: "9.25rem", label: "Family", keep: true, value: (f) => person(f.first, f.last),
      cell: (f) => (
        <div>
          {/* drawn through EntityLink without a link (inside): the name opens Details, and a screen of rows stays under 40 links (P6) */}
          <div className="font-semibold">{f.last ? <EntityLink kind="family" id={f.id} inside>{f.last}</EntityLink> : "Unnamed"}</div>
          <div className={MUTED}><EntityLink kind="family" id={f.id} inside>{person(f.first, f.last)}</EntityLink></div>
        </div>
      ),
    },
    // a child's own line (one fact per column), as tall as the grade's chip beside it, so name and grade stand level; the names link from the Details window, so a screen of rows stays under 40 links (P6)
    { key: "kids", width: "6.5rem", label: "Children", keep: true, value: (f) => f.kids.map((k) => k.name).join(", "),
      cell: (f) => <div className="grid gap-[var(--space-1)]">{f.kids.map((k) => <div key={k.id} className="flex min-h-[var(--space-5)] items-center break-words" title={k.name}><EntityLink kind="child" id={k.id} inside>{k.name.split(" ")[0]}</EntityLink></div>)}</div> },
    { key: "grade", width: "6rem", label: "Grade", keep: true, status: true, value: (f) => f.kids.map((k) => k.grade).join(", "),
      cell: (f) => <div className="grid justify-items-center gap-[var(--space-1)]">{f.kids.map((k) => (k.code ? <GradeChip key={k.id} grade={k.code} label={k.grade ?? k.code} /> : <span key={k.id} className="flex min-h-[var(--space-5)] items-center">–</span>))}</div> },
    {
      key: "status", width: "7.5rem", label: "Status", keep: true, status: true, value: (f) => f.status,
      cell: (f) => {
        const [state, words]: [State, string | undefined] =
          f.status === "overdue" ? ["feeOverdue", undefined]
          : f.status === "soon" ? ["feeSoon", f.days ? `Due in ${f.days} day${f.days === 1 ? "" : "s"}` : "Due today"]
          : f.status === "full" ? ["feePaid", f.otherDue.length ? `${plan.label} paid` : undefined] // "Paid in full" only when no other year is due either
          : ["feeUpToDate", undefined];
        // "2026-27 paid" is wider than the cell with the menu open: it wraps there, inside its chip
        return <StatusChip state={state} words={words} wrap={f.status === "full" && f.otherDue.length > 0} />;
      },
    },
    { key: "balance", width: "8.75rem", label: "Balance", keep: true, num: true, lead: true, value: (f) => f.balance, cell: (f) => <Balance f={f} /> },
    { key: "paid", width: "6.5rem", label: "Paid", keep: true, num: true, value: (f) => f.paid,
      cell: (f) => {
        const share = Number(f.owed) > 0 ? (Number(f.paid) / Number(f.owed)) * 100 : 100;
        const due = Number(f.dueSoFar);
        const bandShare = due > 0 ? ((due - Number(f.overdue)) / due) * 100 : 100;
        return (
          <ShareBar band share={share} bandShare={bandShare} paid={Number(f.paid) > 0}
            label={`${Math.round(share)}% of the year's ${rs(f.owed)} is paid; ${due > 0 ? `${Math.round(bandShare)}% of what is due so far` : "nothing is due yet"}`}>
            {rs(f.paid)}
          </ShareBar>
        );
      } },
    // no Owed column: it is Paid + Balance, and the paid bar says the year's total (Nimish 17 Dec: no duplicate information)
    {
      // one line: what is due next and when, the days late in the state's colour; the instalment's name is the cell's title
      key: "next", width: "8.75rem", label: "Next due", keep: true, value: (f) => f.nextOn ?? f.otherDue[0]?.since ?? null,
      cell: (f) => {
        // another year's late money, under this year's own: the amount, how late, and which year it is for
        const others = f.otherDue.map((o) => (
          <span key={o.year} data-other-year={o.year} className="grid whitespace-nowrap" title={`Past its date in ${o.year}, the oldest due ${dmy(o.since)}. Open Details to see that year.`}>
            <span className="num">{rs(o.amount)}</span>
            <span className="text-[length:var(--text-label)]">
              <span className="font-semibold text-[var(--state-late)]">{between(day, o.since) === 0 ? "today" : `${daysWord(between(o.since, day))} late`}</span> <span className={MUTED}>for {o.year}</span>
            </span>
          </span>
        ));
        if (!f.nextOn) return others.length ? <div className="grid gap-[var(--space-1)]">{others}</div> : null;
        // late money is said as one figure: everything past its date, from the oldest late date (live review 18 Dec: the oldest
        // instalment alone, "₹2,20,000 · 18 days late", sat beside a larger overdue balance and read as a second, different late figure)
        const late = Number(f.overdue) > 0 && f.since;
        const on = late ? f.since! : f.nextOn;
        const amt = late ? f.overdue : (f.nextAmt ?? "0");
        const left = between(day, on);
        const [words, tone] = left < 0 ? [`${daysWord(-left)} late`, "text-[var(--state-late)]"] : left === 0 ? ["today", "text-[var(--state-wait)]"] : [`in ${daysWord(left)}`, left <= plan.soon ? "text-[var(--state-wait)]" : "text-[var(--ink-muted)]"];
        const own = (
          // three short lines, each never wrapped and each inside the cell (Nimish 18 Dec: "₹2,20,000 · 18 days late" on one line ran
          // into the Receipt column): the amount, how late or how soon in the state's colour, then the date of what is still to
          // come. Late money's date is the days late said again, so it is the cell's title only (page check, 29 Dec: rows 110 px tall)
          <span className="grid whitespace-nowrap" title={late ? `Everything past its date, the oldest due ${dmy(on)}` : `${f.nextLabel ?? "Instalment"}, due ${dmy(on)}`}>
            <span className="num">{rs(amt)}</span>
            <span className={`text-[length:var(--text-label)] font-semibold ${tone}`}>{words}</span>
            {late ? null : <span className={MUTED}>{dmy(on)}</span>}
          </span>
        );
        return others.length ? <div className="grid gap-[var(--space-1)]">{own}{others}</div> : own;
      },
    },
    {
      // the family's newest receipt, sent from this row (Nimish 17 Dec): WhatsApp opens the chat, Email queues the PDF; older ones under Details › Payments
      // the number on its own line at label size (it is 14 characters and never wraps), then the send icons and "+n more" under it
      // (Nimish 18 Dec: the number crowded its icons and the "+1" ran past the cell)
      key: "receipt", width: "9.5rem", label: "Receipt", keep: true, value: (f) => f.receipt ?? "",
      cell: (f) => f.receipt ? (
        <div className="grid gap-[var(--space-1)]">
          <Link href={`/fees/receipts?r=${encodeURIComponent(f.receipt)}`} className="num whitespace-nowrap text-[length:var(--text-label)]">{f.receipt}</Link>
          <span className="flex flex-wrap items-center gap-[var(--space-1)]">
            <ReceiptSend icons no={f.receipt} wa={f.waTo ? [f.waTo] : []} email={f.emailable} back={href({ ...keep, rows: q.rows })} sent={f.receiptSent} />
            {f.receipts > 1 ? <PlaceLink href={`${open(f.id)}&tab=payments`} title={`All ${f.receipts} receipts`} className="whitespace-nowrap text-[length:var(--text-label)]">+{f.receipts - 1} more</PlaceLink> : null}
          </span>
        </div>
      ) : null,
    },
  ];

  return (
    <Screen
      stage=""
      title={view ? "Fees by grade" : "Fees"}
      purpose={verdict}
      action={
        <>
          {years.length > 1 ? (
            <div data-segments role="group" aria-label="Year" className="b-seg">
              {years.map((y) => <Link key={y} href={href({ ...keep, year: y, status: undefined, drawer: undefined })} aria-current={y === plan.label ? "page" : undefined}>{y}</Link>)}
            </div>
          ) : null}
          <span className="contents max-md:order-last max-md:block"><ServiceTags services={services} chosen={service} to={(one) => href({ ...keep, service: one, drawer: undefined })} /></span>
          <span className="ml-auto flex flex-wrap gap-[var(--space-2)]">
            {/* a sheet of payments is a desk's job: on a phone the one button is the payment */}
            <span className="contents max-md:hidden"><ActionLink kind="upload" href="/fees/upload">Upload payments</ActionLink></span>
            <ActionLink kind="pay" primary href={open("new")}>Record a payment</ActionLink>
          </span>
        </>
      }
    >
      {q.said && !receipt ? <Notice tone="neem">{q.said.slice(0, 300)}</Notice> : null}
      {drawer ? <FeeDrawer receipt={receipt} id={drawer} early={early} plan={plan} families={fams} years={years} actor={me.email} keep={keep} closeHref={href(keep)} here={open(drawer)} day={day} refused={q.refused} said={q.done} done={done} tab={q.tab} /> : null}
      <StatTiles
        label="Fees summary"
        stats={[
          { id: "owed", line: `${service ? `${SERVICE_WORDS[service]} for the year` : "Owed for the year"} · ${families(all.families)}`, value: short(all.owed), icon: "money", tone: "quiet", marks: narrowed ? undefined : figure("fees.families", all.families, plan.label) },
          { id: "paid", line: `Collected · ${families(all.payers)}`, value: short(all.paid), icon: "done", tone: "ok" },
          { id: "late", line: `Past due · ${families(all.late)}`, value: short(all.lateSum), icon: "late", tone: all.late ? "act" : "quiet", marks: narrowed ? undefined : figure("fees.past-due", short(all.lateSum), plan.label), href: href({ ...keep, status: "overdue", drawer: undefined }) },
          ...(all.soon ? [{ id: "soon", line: `Due in ${plan.soon} days · ${families(all.soon)}`, value: short(all.soonSum), icon: "to-confirm" as const, tone: "wait" as const, href: href({ ...keep, status: "soon", drawer: undefined }) }] : []),
          ...otherYears.map((o) => ({ id: `other-${o.year}`, line: `Past due for ${o.year} · ${families(o.families)}`, value: short(o.sum), icon: "late" as const, tone: "act" as const, marks: narrowed ? undefined : figure("fees.past-due", short(o.sum), o.year), href: href({ ...keep, year: o.year, status: "overdue", drawer: undefined }) })),
        ]}
      />
      {view ? (
        <section aria-label="By grade" className="grid gap-[var(--space-2)]">
          <p className="m-0" data-takeaway>{takeaway}</p>
          {plan.rules === "copied" ? <p className={`${MUTED} m-0`}>This year holds only what was still owed on 7-Dec-2026, so Collected is not the year’s collection rate.</p> : null}
          <DataTable
            label="By grade"
            columns={gradeColumns}
            rows={[...grades.rows, total]}
            rowKey={(g) => g.code ?? g.name}
            limit={grades.rows.length + 1}
            more={{ page: 1, href: () => href(keep) }}
            selected={(g) => g.code !== null && g.code === cut.grade}
          />
        </section>
      ) : (
        <section aria-label="All families" className="grid gap-[var(--space-2)]">
          <FilterBar
            action={HERE}
            wrap
            // the status, the grade and the search are the everyday cut, on one line; the rest wait behind "More filters", which opens by itself while one is on
            shown={0}
            filters={[
              ...(classes.length ? [{ name: "class", label: "Class", value: cut.klass, all: "Every class", options: classes.map((c) => [c.id, c.name] as const) }] : []),
              { name: "age", label: "Overdue age", value: cut.age, all: "Any", options: AGES.map((a) => [a, AGE_WORDS[a]] as const) },
              // a child whose programme for this year is their first at the school (intake "new": admitted, ADR 0230)
              { name: "joining", label: "Joining", value: cut.joining, all: "Everyone", options: [["new", `New joiners in ${plan.label}`] as const] },
            ]}
            keep={{ year, service }}
            search={{ name: "q", value: q.q, placeholder: "Find a parent or child" }}
            segments={[
              {
                name: "status",
                label: "Status",
                value: status,
                all: { value: "all", label: "All", count: found.length },
                options: [
                  ...(checks.length ? [{ value: "check", label: "Needs a check", count: found.filter((r) => checked.has(r.id)).length, state: "act" as const }] : []),
                  { value: "overdue", label: "Overdue", count: count("overdue"), state: "act" as const },
                  { value: "soon", label: `Due in ${plan.soon} days`, count: count("soon"), state: "wait" as const },
                  { value: "ok", label: "Up to date", count: count("ok"), state: "ok" as const },
                  { value: "full", label: found.some((r) => r.status === "full" && r.otherDue.length) ? `${plan.label} paid` : "Paid in full", count: count("full"), state: "ok" as const },
                ],
              },
              {
                // the children in each grade; what is collected of each is under By grade
                name: "grade",
                label: "Grade",
                pick: true,
                value: cut.grade,
                all: { value: "", label: "Every grade", count: total.children },
                options: grades.rows.flatMap((g) => (g.code ? [{ value: g.code, label: g.name, count: g.children }] : [])),
              },
            ]}
          />
          {status === "check" ? <p className={`${MUTED} m-0`}>The fee sheet and the school&rsquo;s record disagree for these families. Open one, compare, and mark it checked; its reminders wait until then.</p> : null}
          {shown.length ? (
            <div data-phone-cap={every ? undefined : PHONE}>
            <DataTable
              label="All families"
              columns={columns}
              rows={shown}
              rowKey={(f) => f.id}
              limit={shown.length}
              more={{ page: 1, href: () => href(keep) }}
              selected={(f) => f.id === drawer}
              tone={(f) => (f.status === "overdue" ? "act" : f.status === "soon" ? "wait" : f.status === "full" ? "ok" : undefined)}
              wide
              tableClass="words"
              select={{
                // remind many at once: the chosen families' WhatsApp links on one page, each opened by hand (nothing is sent from the console)
                form: "fees-pick", name: "family", value: (f) => f.id, label: (f) => `${f.last || "Unnamed"} family`, noun: ["family", "families"],
                actions: (
                  <>
                    <ActionButton kind="send" icon="whatsapp" small formAction="/fees/remind" formMethod="get">Remind on WhatsApp</ActionButton>
                    {/* their receipts by email, each parent once (ADR 0252): opens the emails as they would go, and only their Send queues them */}
                    <ActionButton kind="send" icon="email" small formAction="/fees/receipts" formMethod="get">Email receipts…</ActionButton>
                  </>
                ),
              }}
              // Details over Remind, one under the other (18 Dec: side by side they pushed the table past a 1440 screen with the menu open)
              actionsWidth="6.5rem"
              actions={(f) => (
                <span className="grid w-full gap-[var(--space-1)] max-md:flex max-md:justify-end">
                  <Button asChild variant="outline" size="sm">
                    <PlaceLink href={open(f.id)}>Details</PlaceLink>
                  </Button>
                  {f.status === "overdue" && !f.held ? (
                    <ActionLink kind="send" small href={`${HERE}/${f.id}/whatsapp`} target="_blank" rel="noopener">Remind</ActionLink>
                  ) : null}
                </span>
              )}
            />
            </div>
          ) : (
            <EmptyState>Nobody matches this search.</EmptyState>
          )}
          {hidden ? (
            <p className={`${MUTED} m-0 max-md:hidden`} data-hidden-rows={hidden}>
              {shown.length} of {list.length} shown, most pressing first. Pick a status or a grade above, or <Link href={href({ ...keep, rows: "all", drawer: undefined })}>show all {list.length}</Link>.
            </p>
          ) : null}
          {!every && shown.length > PHONE ? (
            <p className={`${MUTED} m-0 md:hidden`} data-phone-hidden={list.length - PHONE}>
              {PHONE} of {list.length} shown, most pressing first. Pick a status or a grade above, or <Link href={href({ ...keep, rows: "all", drawer: undefined })}>show all {list.length}</Link>.
            </p>
          ) : null}
        </section>
      )}
      {/* the year's families and children against the school's roll, so 120 here and 132 on Families read as one whole (ADR 0271): under the list, which comes first */}
      <RollLine roll={roll} fees={feesRoll} />
    </Screen>
  );
}
