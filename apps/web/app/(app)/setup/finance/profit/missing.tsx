import type { ReactNode } from "react";
import Link from "@/components/link";
import { StatusChip } from "@/components/status-chip";
import { ActionLink } from "@/components/ui/action";
import { rs } from "@/lib/money-format";
import { monthsBetween, sayMonths, type Period } from "../period";
import { sayList, type OverTime } from "./over-time";

/** What stands between these figures and the truth, said before them: costs not entered yet, with the two ways to enter them, money with no company, and the
 *  months from before the console held whole records. Nobody reads a profit off half the costs. `costs`: only what bears on
 *  money out, whose own bar has the two uploads. */
export function Missing({ g, p, costs }: { g: OverTime; p: Period; costs?: boolean }) {
  const { pay, bills } = g.missing;
  const unsaid = g.lines.filter((l) => !costs || l.side === "cost").reduce((t, l) => t + Math.abs(l.unsaid), 0);
  const words = [pay.length ? `Salaries are missing for ${sayList(pay)}.` : "", bills.length ? `Bills are missing for ${sayList(bills)}.` : ""].filter(Boolean).join(" ");
  const upload = costs ? null : (
    <>
      {pay.length ? <ActionLink kind="upload" small href={`/setup/finance/pay?month=${p.to}&upload=1`}>Upload salaries</ActionLink> : null}
      {bills.length ? <ActionLink kind="upload" small href={`/setup/finance/bills?month=${p.to}&upload=1`}>Upload bills</ActionLink> : null}
    </>
  );
  const notes: { id: string; chip: string; words: ReactNode; act?: ReactNode }[] = [
    ...(words ? [{ id: "costs", chip: "Not all in", words: g.known.now ? `${words} Costs are higher than shown until they are in.` : `No costs are entered for ${sayMonths(p.from, p.to)} yet${costs ? "" : ", so there is no profit to show"}.`, act: upload }] : []),
    ...(unsaid ? [{ id: "company", chip: "No company", words: <>{rs(Math.round(unsaid))} is on lines that belong to no company yet. <Link href="/setup/finance">Choose each business&rsquo;s company</Link></> }] : []),
    ...(!costs && monthsBetween(p.from, p.to).some((m) => m < "2027-06") ? [{ id: "before", chip: "Part of the picture", words: "Before June 2027 some daycare, after-school and bus fees were never loaded; before June 2026, no tuition." }] : []),
  ];
  if (!notes.length) return null;
  return (
    <ul aria-label="Before you read these figures" className="m-0 grid list-none gap-[var(--space-1)] p-0">
      {notes.map((n) => (
        <li key={n.id} className="flex flex-wrap items-center gap-[var(--space-2)]">
          <StatusChip state="waiting" words={n.chip} compact />
          <span>{n.words}</span>
          {n.act}
        </li>
      ))}
    </ul>
  );
}
