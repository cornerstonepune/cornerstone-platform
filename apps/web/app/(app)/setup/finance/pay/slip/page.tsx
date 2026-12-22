import { notFound } from "next/navigation";
import { Screen } from "@/components/app-frame";
import { NotYours } from "@/components/not-yours";
import { Payslip } from "@/components/payslip";
import { PrintButton } from "@/components/print-button";
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import { mayFinance } from "../../data";
import { DAY, ITEMS, MONTH, aMonth } from "../../words";
import { payOf, type Kept } from "../data";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

// One payslip (SO-finance-pay, ADR 0286), alone, as it prints on A5 or saves as a PDF. A founder hands it over; nothing is sent from here.
export default async function SlipPage({ searchParams }: Props) {
  await requireStaff();
  if (!(await requireRight("finance")) || !(await mayFinance())) return <NotYours what="A payslip" right />;
  const q = await searchParams;
  const month = aMonth(q.month);
  const s = month ? (await payOf(month)).slips.find((x) => x.id === q.id) : undefined;
  if (!s || !month) notFound();
  const worked = Math.round((s.pay - s.extra) * 100) / 100;
  return (
    <Screen stage="School setup" title={`Payslip · ${s.name}`} purpose="Founders only. Print it, or save it as a PDF." action={<PrintButton />}>
      <Payslip
        p={{
          employer: s.entity, name: s.name, role: s.role, month: MONTH(month), closed: s.closed, paid: s.paid_on ? DAY(s.paid_on) : null, reference: s.paid_ref,
          days: s.days, unpaidDays: s.unpaid_days, earned: [["Salary", worked], ...(s.extra ? [[s.extra_why ?? "Extra", s.extra] as [string, number]] : [])],
          kept: (["pf", "esi", "pt", "lwf", "tds"] as Kept[]).filter((k) => s[k] > 0).map((k) => [ITEMS[k].name, s[k]]), claims: s.claims, net: s.net,
        }}
      />
    </Screen>
  );
}
