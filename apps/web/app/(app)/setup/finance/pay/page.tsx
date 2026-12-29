import { Screen } from "@/components/app-frame";
import { Face } from "@/components/cue";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { Section } from "@/components/section";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
import { ActionLink } from "@/components/ui/action";
import { requireStaff } from "@/lib/auth";
import { rs } from "@/lib/money-format";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { campuses } from "../books/data";
import { financeSetup, mayFinance } from "../data";
import { MonthNav } from "../month-nav";
import { BUSINESSES, DAY, ITEMS, MONTH, WORK, aMonth, monthsFrom, shiftMonth } from "../words";
import { SheetUpload } from "../upload";
import { payOf, type Person, type Slip } from "./data";
import { ClosePay, DropPay, SalaryEditor, SlipEditor, StartPay } from "./editors";
import { uploadSalaries } from "./upload";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

const LEFT = <StatusChip state="waiting" words="no longer active" compact />;

// School setup › Finance › Salaries and pay (SO-finance-pay, ADR 0286): each month's payslips by the entity that employs, salary with approved claims, and
// what everyone is paid. It moves no money and tells no member of staff anything.
export default async function PayPage({ searchParams }: Props) {
  await requireStaff();
  if (!(await requireRight("finance")) || !(await mayFinance())) return <NotYours what="Salaries and pay" right />;
  const q = await searchParams;
  const [{ month, today, on, staff, slips }, places, setup] = await Promise.all([payOf(aMonth(q.month)), campuses(), financeSetup()]);
  if (q.upload)
    return (
      <Screen stage="Money" title="Upload salaries" purpose="Founders only. Everyone's salary at once from an Excel file. It pays nobody and tells nobody.">
        <p className="m-0"><a href="/setup/finance/pay/template" download className="inline-flex min-h-[var(--tap)] items-center text-[var(--action-soft-ink)]">Download everyone&rsquo;s names to fill (.xlsx)</a> or use your own sheet: it needs a Name and a Salary column, and their work.</p>
        <SheetUpload
          action={uploadSalaries}
          heads={[{ label: "Name" }, { label: "Now", width: "8rem" }, { label: "From", width: "6rem" }, { label: "Work", width: "12rem" }, { label: "Company", width: "12rem" }]}
          says={[
            { name: "from", label: "From the month, where the file does not say", options: [month, ...monthsFrom(shiftMonth(month, -9), 13).filter((m) => m !== month)].map((m) => ({ id: m, name: MONTH(m) })) },
            { name: "entity", label: "Company, where neither the file nor the business says", none: "Choose one", options: setup.entities },
          ]}
          asks={{ question: "Who are these?", options: staff.map((p) => ({ id: p.staff_id, name: p.name })) }}
          noun={["salary", "salaries"]}
          back={{ href: `/setup/finance/pay?month=${month}`, label: "Back to salaries" }}
        />
      </Screen>
    );
  const paid = staff.filter((p) => (p.monthly ?? 0) > 0);
  const unopened = paid.filter((p) => !slips.some((s) => s.staff_id === p.staff_id)).length;
  const drafts = slips.filter((s) => !s.closed).length;
  const missing = staff.filter((p) => p.monthly === null).length;
  const sum = (k: "pay" | "kept" | "claims" | "net") => rs(slips.reduce((t, s) => t + s[k], 0));

  const slipCols: Column<Slip>[] = [
    { key: "name", label: "Name", keep: true, line: true, value: (s) => s.name, cell: (s) => <span className="inline-flex items-center gap-[var(--space-2)]"><Face name={s.name} /><Link href={`/setup/finance/pay/slip?month=${month}&id=${s.id}`}>{s.name}</Link>{s.active ? null : LEFT}</span> },
    { key: "business", label: "Business", width: "8rem", value: (s) => BUSINESSES[s.business].name },
    { key: "monthly", label: "Salary", width: "8rem", num: true, value: (s) => rs(s.monthly) },
    { key: "pay", label: "Pay", width: "8rem", keep: true, num: true, value: (s) => rs(s.pay) },
    { key: "kept", label: "Kept back", width: "8rem", keep: true, num: true, value: (s) => rs(s.kept) },
    { key: "claims", label: "Claims", width: "8rem", keep: true, num: true, value: (s) => rs(s.claims) },
    { key: "net", label: "To the bank", width: "9rem", keep: true, num: true, lead: true, value: (s) => rs(s.net) },
    { key: "act", label: "", width: "9rem", keep: true, value: () => "", cell: (s) => (s.closed ? <StatusChip state="done" words="Paid" compact /> : <SlipEditor slip={s} on={on[s.entity_id] ?? []} />) },
  ];
  const staffCols: Column<Person>[] = [
    { key: "name", label: "Name", keep: true, line: true, value: (p) => p.name, cell: (p) => <span className="inline-flex items-center gap-[var(--space-2)]"><Face name={p.name} />{p.name}{p.active ? null : LEFT}</span> },
    { key: "role", label: "Role", width: "9rem", value: (p) => p.role ?? "" },
    { key: "monthly", label: "Salary a month", width: "11rem", keep: true, num: true, lead: true, value: (p) => rs(p.monthly ?? 0), cell: (p) => (p.monthly === null ? <StatusChip state="waiting" words="no salary yet" compact /> : p.monthly === 0 ? "Stopped" : rs(p.monthly)) },
    { key: "since", label: "Since", width: "10rem", keep: true, value: (p) => p.since ?? "", cell: (p) => <>{p.since ? MONTH(p.since) : ""}{p.next_from && p.next_monthly !== null ? <span className="block">{rs(p.next_monthly)} from {MONTH(p.next_from)}</span> : null}</> },
    { key: "business", label: "Business", width: "8rem", value: (p) => (p.business ? BUSINESSES[p.business].name : "") },
    { key: "work", label: "Work", width: "9rem", value: (p) => (p.monthly && p.level ? WORK[p.level].replace(/ \(.*/, "") : ""), cell: (p) => (!p.monthly ? "" : p.level ? WORK[p.level].replace(/ \(.*/, "") : <StatusChip state="waiting" words="not said" compact />) },
    { key: "entity", label: "Employed by", width: "15rem", keep: true, line: true, value: (p) => p.entity ?? "" },
    { key: "act", label: "", width: "9rem", keep: true, value: () => "", cell: (p) => <SalaryEditor person={p} month={month} campuses={places} entities={setup.entities} businesses={setup.businesses} /> },
  ];
  return (
    <Screen
      stage="Money"
      title={`Salaries and pay · ${MONTH(month)}`}
      purpose="Founders only. A month's pay is the salary plus approved claims. This page moves no money and sends nothing to staff."
      action={<>{unopened ? <StartPay month={month} people={unopened} /> : null} <ActionLink kind="upload" href={`/setup/finance/pay?month=${month}&upload=1`}>Upload an Excel</ActionLink></>}
    >
      <MonthNav month={month} href={(m) => `/setup/finance/pay?month=${m}`} />
      <StatTiles
        label="The month"
        stats={[
          { id: "pay", line: "Pay", value: sum("pay"), icon: "receipts", tone: "quiet" },
          { id: "kept", line: "Kept back", value: sum("kept"), icon: "claims", tone: "quiet" },
          { id: "claims", line: "Claims paid with it", value: sum("claims"), icon: "claims", tone: "quiet" },
          { id: "net", line: "To the bank", value: sum("net"), icon: "money", tone: "quiet" },
          { id: "missing", line: "Without a salary here", n: missing, icon: "to-confirm", tone: missing ? "wait" : "quiet" },
        ]}
      />
      {setup.entities.map((e) => {
        const mine = slips.filter((s) => s.entity_id === e.id);
        const open = mine.filter((s) => !s.closed);
        const items = on[e.id] ?? [];
        const done = mine.find((s) => s.closed);
        return mine.length ? (
          <Section
            key={e.id}
            title={e.name}
            count={mine.length}
            label={`Pay of ${e.name}`}
            why={items.length ? `On for this entity: ${items.map((k) => ITEMS[k].name).join(", ")}. Enter what your accountant says is kept back.` : "Nothing is kept back: every switch is off for this entity."}
            aside={open.length ? <ClosePay month={month} entity={e} slips={open} on={items} today={today} /> : done?.paid_on ? `Paid ${DAY(done.paid_on)} · ${done.paid_ref}` : undefined}
          >
            <DataTable label={`Payslips of ${e.name}`} columns={slipCols} rows={mine} rowKey={(s) => s.id} limit={mine.length} wide />
          </Section>
        ) : null;
      })}
      {slips.length ? null : <EmptyState>{paid.length ? `${MONTH(month)}'s pay is not open yet.` : "Add a salary to someone below, then open the month's pay."}</EmptyState>}
      {drafts ? <DropPay month={month} drafts={drafts} /> : null}
      <Section title="Salaries" count={staff.length} label="Salaries">
        <DataTable label="Everyone's salary" columns={staffCols} rows={staff} rowKey={(p) => p.staff_id} limit={staff.length} wide />
      </Section>
    </Screen>
  );
}
