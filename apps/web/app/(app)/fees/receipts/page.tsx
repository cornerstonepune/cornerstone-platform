import { redirect } from "next/navigation";
import { requireRight } from "@/lib/rights";
import { Crumbs } from "@/components/crumbs";
import { Screen } from "@/components/app-frame";
import { DetailPanel } from "@/components/detail-panel";
import { EntityLink } from "@/components/entity-link";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { Receipt, whenWords } from "@/components/receipt";
import { Button } from "@/components/ui/button";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import { emailReceipt, testReceipt } from "./actions";
import { mobile, one, whatsapp } from "./data";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/fees/receipts";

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

  const panel = (
    <DetailPanel
      open={{
        key: `receipt:${open.no}`,
        kind: "note",
        icon: "money",
        title: open.no,
        closeHref: family,
        tabs: [
          {
            key: "receipt",
            label: "Receipt",
            body: (
              <div className="grid grid-cols-[minmax(0,1fr)] gap-[var(--space-2)]">
                <Receipt r={open} />
                {said ? <p className="m-0" role="status">{said}</p> : null}
                <div className="flex flex-wrap items-stretch gap-[var(--space-2)]">
                  {open.parents.filter((p) => mobile(p.phone)).map((p) => (
                    <Button key={p.id} asChild icon="whatsapp" className="min-w-0 shrink whitespace-normal text-center">
                      <a href={whatsapp(p.phone as string, p.first, open, open.school)} target="_blank" rel="noopener">
                        Send to <EntityLink kind="family" id={open.link.family} inside>{p.first}</EntityLink> on WhatsApp
                      </a>
                    </Button>
                  ))}
                  {open.parents.some((p) => p.email) ? (
                    <form action={emailReceipt}>
                      <input type="hidden" name="r" value={open.no} />
                      <Button type="submit" icon="email" variant="secondary">Email to parents</Button>
                    </form>
                  ) : null}
                  <form action={testReceipt}>
                    <input type="hidden" name="r" value={open.no} />
                    <Button type="submit" variant="outline">Email me a test</Button>
                  </form>
                  <Button asChild variant="secondary" className="shrink-0">
                    <Link href={`${HERE}/print?r=${encodeURIComponent(open.no)}`}>Print</Link>
                  </Button>
                </div>
                <p className="m-0 text-[length:var(--text-secondary)]">
                  {open.parents.some((p) => mobile(p.phone)) ? "" : "No parent's mobile on file. "}
                  {open.parents.some((p) => p.email) ? "" : "No parent's email on file. "}
                  {open.sent ? `So far: ${open.sent}.` : "Not sent yet."} {whenWords(open)}.
                </p>
              </div>
            ),
          },
        ],
      }}
      summary={{ title: "Receipt", stats: [] }}
    />
  );

  return (
    <Screen stage="Fees" title={`Receipt ${open.no}`} purpose="The receipt as the parent gets it. Send it, test it on yourself, or print it."
      trail={<Crumbs parts={[{ label: "Fees", href: family }]} here={open.no} />} next={null} panel={panel}>
      <p className="m-0"><Link href={family}>Back to the family&rsquo;s payments</Link></p>
    </Screen>
  );
}
