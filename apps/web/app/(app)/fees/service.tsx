import Link from "@/components/link";
import { SERVICE_WORDS, type FeeService } from "@/lib/fee-services";
import { rs, type FeeLine } from "./data";

// School fees, transport, daycare and clubs are separate accounts (ADR 0296): the two parts of the Fees list that say so.

/** Which of them the page is of: one chosen, every figure and row on it is that one's alone. Nothing to choose while a year charges one thing. */
export function ServiceTags({ services, chosen, to }: { services: readonly { service: FeeService; families: number }[]; chosen?: FeeService; to: (service?: FeeService) => string }) {
  if (services.length < 2) return null;
  return (
    <div data-segments="service" role="group" aria-label="What the fees are for" className="b-seg w-fit max-w-full flex-wrap">
      <Link href={to()} aria-current={chosen ? undefined : "page"}>Everything</Link>
      {services.map((s) => (
        <Link key={s.service} href={to(s.service)} aria-current={s.service === chosen ? "page" : undefined}>{SERVICE_WORDS[s.service]} <span className="num">{s.families}</span></Link>
      ))}
    </div>
  );
}

/** What is left, and under it what is left of each for a family with more than one, the late ones in the late colour. */
export function Balance({ f }: { f: FeeLine }) {
  if (!f.parts.length) return rs(f.balance);
  return (
    <span className="grid justify-items-end">
      <span>{rs(f.balance)}</span>
      {f.parts.map((p) => (
        <span key={p.service} data-service={p.service} className={`whitespace-nowrap text-[length:var(--text-label)] font-normal ${p.overdue > 0 ? "text-[var(--state-late)]" : "text-[var(--ink-muted)]"}`}>
          {SERVICE_WORDS[p.service]} {p.balance > 0 ? rs(p.balance) : "paid"}
        </span>
      ))}
    </span>
  );
}
