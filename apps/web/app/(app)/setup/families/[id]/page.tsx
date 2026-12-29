import { Screen } from "@/components/app-frame";
import { EntityLink } from "@/components/entity-link";
import { Crumbs } from "@/components/crumbs";
import { NotYours } from "@/components/not-yours";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import { FamilyView, readFamily } from "./family-view";
import { familyNo } from "@/lib/numbers";
import { needRight, requireRight } from "@/lib/rights";
import { Notice } from "@/components/parts";
import { refusedWords, saidWords } from "../../../fees/answers";
import { recorded } from "../../../fees/data";
import { PAY_REFUSED } from "../../../fees/pay-form";
import { Saved } from "../../../fees/saved";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

// One family's full page (ADR 0308): its fees, what it asked and was sent, its parents and children. Office only.
export default async function FamilyPage({ params, searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Families" />;
  // the staff reach refuses first, in its own words (its tests name them); then the line's right (ADR 0198)
  await needRight("families");
  const { id } = await params;
  const q = await searchParams;
  const one = (k: string) => (typeof q[k] === "string" ? (q[k] as string) : undefined);
  // a payment recorded on this page answers here, its receipt ready to send
  const [got, fees] = await Promise.all([readFamily(id, me.email), requireRight("fees")]);
  if (!got) return <NotYours what="Families" />;
  const paid = one("done");
  const refused = fees ? one("refused") : undefined;
  const done = fees && paid && UUID.test(paid) ? await recorded(paid) : null;
  const raised = one("raised");
  return (
    <Screen
      stage=""
      title={got.family.heading}
      heading={<EntityLink kind="family" id={id}>{got.family.heading}</EntityLink>}
      trail={<Crumbs parts={[{ label: "Families", href: "/setup/families" }]} here={<><EntityLink kind="family" id={id} inside>{got.family.heading}</EntityLink> <span className="num">{familyNo(got.family.no)}</span></>} />}
      purpose="One family: what they owe and have paid, what they asked, and their details."
    >
      {done && done.family === id ? <Saved done={done} /> : null}
      {/* a fee line changed, a payment put right or a charge added on this page answers here too */}
      {fees && paid && saidWords(paid) ? <Notice tone="neem">{saidWords(paid)}</Notice> : null}
      {refused && !PAY_REFUSED[refused] ? <Notice tone="terracotta" alert>{refusedWords(refused)}</Notice> : null}
      {raised && UUID.test(raised) ? <Notice tone="neem">Ticket raised. It is first in the list below, and whoever answers it sees it now.</Notice> : null}
      <FamilyView id={id} family={got.family} next={got.next} tab={one("tab")} me={me.email} refused={refused} raised={raised} />
    </Screen>
  );
}
