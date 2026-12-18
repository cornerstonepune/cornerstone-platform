import { redirect } from "next/navigation";
import { requireRight } from "@/lib/rights";
import { Crumbs } from "@/components/crumbs";
import { Screen } from "@/components/app-frame";
import { NotYours } from "@/components/not-yours";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import { one } from "./data";
import { ReceiptView } from "./view";
import FeesPage from "../page";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

// One receipt, opened from its family's row on Fees or from Details › Payments (Nimish 17 Dec: receipts live at the family,
// no list page of their own): the receipt, and its ways out (WhatsApp, email, a test to yourself, print). Any other address
// here goes to Fees.
export default async function Receipts({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Receipts" />;
  if (!(await requireRight("receipts"))) return <NotYours what="Receipts" right />;
  const q = await searchParams;
  const said = (q.said ?? "").slice(0, 300);
  const open = q.r ? await one(q.r.slice(0, 40), me.email) : null;
  if (!open) redirect("/fees");
  const family = `/fees?drawer=${open.link.family}&tab=payments`;
  // the receipt opens at its family, over the Fees list, full and as the parent gets it (Nimish 18 Dec: no page of its own;
  // 17 Dec this page drew it squeezed into a side panel beside an empty page). The address stays, so every link to it holds.
  if (await requireRight("fees")) return <FeesPage searchParams={Promise.resolve({ drawer: open.link.family, receipt: open.no, tab: "receipt", said: said || undefined })} />;

  return (
    <Screen stage="Fees" title="Receipt" purpose="The receipt as the parent gets it. Send it, test it on yourself, or print it."
      trail={<Crumbs parts={[{ label: "Fees", href: family }]} here={open.no} />} next={null}>
      <ReceiptView r={open} said={said || undefined} back={family} />
    </Screen>
  );
}
