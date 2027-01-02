import { DetailPanel } from "@/components/detail-panel";
import { Notice } from "@/components/parts";
import { refusedWords } from "./answers";
import type { Option } from "./data";
import { PayForm } from "./pay-form";
import { emailChosen } from "./receipts/actions";
import { emailOn, emailWaiting, emailWords, one } from "./receipts/data";
import { EmailCheck, ReceiptView } from "./receipts/view";

// The windows an address opens (ADR 0337), each doing one thing: on Money's list, a payment whose family is still to be chosen and the ticked families' receipts by email;
// on a family's page, one of its receipts. Everything else about a family is on its page.
const none = { title: "", stats: [] };

/** A payment whose family is still to be chosen (New, Payment from a parent). Saved, it opens that family's page, the receipt ready to send. */
export function PaymentWindow({ families, years, day, refused, closeHref }: { families: Option[]; years: string[]; day: string; refused?: string; closeHref: string }) {
  return (
    <DetailPanel
      modal
      summary={none}
      open={{
        key: "payment:new", kind: "child", icon: "money", title: "Record a payment", closeHref, tabs: [],
        lead: (
          <section aria-label="Record a payment" className="grid grid-cols-[minmax(0,1fr)] gap-[var(--space-3)]">
            {refused ? <Notice tone="terracotta" alert>{refusedWords(refused)}</Notice> : null}
            <PayForm family="new" families={families} years={years} day={day} twin={refused === "twin"} refused={Boolean(refused)} />
          </section>
        ),
      }}
    />
  );
}

/** Every receipt of the ticked families not yet emailed, each email as it would go; only its Send queues them (Nimish 18 Dec: never unseen). */
export async function EmailWindow({ families, closeHref }: { families: string[]; closeHref: string }) {
  const [waiting, on] = await Promise.all([emailWaiting(null, families), emailOn()]);
  const words = waiting[0] ? await emailWords(waiting[0].no, waiting[0].first) : { error: "" };
  return (
    <DetailPanel
      modal
      summary={none}
      open={{
        key: "email:receipts", kind: "child", icon: "email", title: "Email receipts", closeHref, tabs: [],
        lead: <EmailCheck waiting={waiting} words={words} on={on} action={emailChosen} cancel={closeHref} fields={{ family: families }} many />,
      }}
    />
  );
}

/** One receipt of this family, as the parent gets it, and its ways out. `email`: with the email as it would go, which only its Send queues. */
export async function ReceiptWindow({ no, family, actor, email, said, closeHref }: { no: string; family: string; actor: string; email?: boolean; said?: string; closeHref: string }) {
  const r = await one(no, actor);
  if (r?.link.family !== family) return null;
  const check = email ? await Promise.all([emailWaiting(no), emailOn()]).then(async ([waiting, on]) => ({ waiting, on, words: await emailWords(no, waiting[0]?.first ?? "parent") })) : undefined;
  return (
    <DetailPanel
      modal
      summary={none}
      open={{ key: `receipt:${no}`, kind: "child", icon: "receipts", title: `Receipt ${no}`, closeHref, tabs: [], lead: <ReceiptView r={r} said={said} check={check} /> }}
    />
  );
}
