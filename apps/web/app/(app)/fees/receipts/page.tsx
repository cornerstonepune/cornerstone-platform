import { redirect } from "next/navigation";
import { requireRight } from "@/lib/rights";
import { Crumbs } from "@/components/crumbs";
import { Screen } from "@/components/app-frame";
import { NotYours } from "@/components/not-yours";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import { emailOn, emailWaiting, emailWords, one } from "./data";
import { emailChosen } from "./actions";
import { EmailCheck, ReceiptView } from "./view";
import FeesPage from "../page";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// One receipt, opened from its family's row on Fees or from Details › Payments (Nimish 17 Dec: receipts live at the family,
// no list page of their own): the receipt, and its ways out (WhatsApp, email, a test to yourself, print). Any other address
// here goes to Fees.
export default async function Receipts({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Receipts" />;
  if (!(await requireRight("receipts"))) return <NotYours what="Receipts" right />;
  const q = await searchParams;
  const str = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const said = str(q.said).slice(0, 300);
  // the Fees list's "Email receipts…" with families ticked: every email it would send, checked before one Send (Nimish 18 Dec)
  const families = [q.family ?? []].flat().filter((x) => UUID.test(x)).slice(0, 500);
  if (!q.r && families.length) {
    const [waiting, on] = await Promise.all([emailWaiting(null, families), emailOn()]);
    const words = waiting[0] ? await emailWords(waiting[0].no, waiting[0].first) : { error: "" };
    return (
      <Screen stage="Fees" title="Email receipts" purpose="Every email these families' receipts would send, before any goes."
        trail={<Crumbs parts={[{ label: "Fees", href: "/fees" }]} here="Email receipts" />} next={null}>
        <EmailCheck waiting={waiting} words={words} on={on} action={emailChosen} cancel="/fees" fields={{ family: families }} many />
      </Screen>
    );
  }
  const open = q.r ? await one(str(q.r).slice(0, 40), me.email) : null;
  if (!open) redirect("/fees");
  const family = `/fees?drawer=${open.link.family}&tab=payments`;
  // the receipt opens at its family, over the Fees list, full and as the parent gets it (Nimish 18 Dec: no page of its own;
  // 17 Dec this page drew it squeezed into a side panel beside an empty page). The address stays, so every link to it holds.
  const preview = str(q.preview) === "email" ? "email" : undefined;
  if (await requireRight("fees")) return <FeesPage searchParams={Promise.resolve({ drawer: open.link.family, receipt: open.no, tab: "receipt", said: said || undefined, preview })} />;
  const check = preview
    ? await Promise.all([emailWaiting(open.no), emailOn()]).then(async ([waiting, on]) => ({ waiting, on, words: await emailWords(open.no, waiting[0]?.first ?? "parent") }))
    : undefined;

  return (
    <Screen stage="Fees" title="Receipt" purpose="The receipt as the parent gets it. Send it, test it on yourself, or print it."
      trail={<Crumbs parts={[{ label: "Fees", href: family }]} here={open.no} />} next={null}>
      <ReceiptView r={open} said={said || undefined} check={check} back={family} />
    </Screen>
  );
}
