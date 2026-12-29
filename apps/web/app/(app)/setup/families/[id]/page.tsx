import { Screen } from "@/components/app-frame";
import { EntityLink } from "@/components/entity-link";
import Link from "@/components/link";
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

// One family (docs/loop/notes/school-os.md §2, SO-family): its children with this year's and next year's programme, and its parents. Office only.
// The same body opens in the Families page's side panel (?open=family:<id>), so the office corrects a family without leaving the list.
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
  return (
    <Screen stage="" title={got.family.heading} heading={<EntityLink kind="family" id={id}>{got.family.heading}</EntityLink>} purpose="One family: its children and its parents.">
      <p className="mb-2">
        <Link href="/setup/families">← Families</Link> <span className="num text-[var(--ink-muted)]">Family {familyNo(got.family.no)}</span>
      </p>
      {done && done.family === id ? <Saved done={done} /> : null}
      {/* a fee line changed, a payment put right or a charge added on this page answers here too */}
      {fees && paid && saidWords(paid) ? <Notice tone="neem">{saidWords(paid)}</Notice> : null}
      {refused && !PAY_REFUSED[refused] ? <Notice tone="terracotta" alert>{refusedWords(refused)}</Notice> : null}
      <FamilyView id={id} family={got.family} next={got.next} tab={one("tab")} me={me.email} refused={refused} />
    </Screen>
  );
}
