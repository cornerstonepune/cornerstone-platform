import { Screen } from "@/components/app-frame";
import { EntityLink } from "@/components/entity-link";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import { FamilyView, readFamily } from "./family-view";
import { needRight } from "@/lib/rights";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

// One family (docs/loop/notes/school-os.md §2, SO-family): its children with this year's and next year's programme, and its parents. Office only.
// The same body opens in the Families page's side panel (?open=family:<id>), so the office corrects a family without leaving the list.
export default async function FamilyPage({ params, searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Families" />;
  // the staff reach refuses first, in its own words (its tests name them); then the line's right (ADR 0198)
  await needRight("families");
  const { id } = await params;
  const tab = (await searchParams).tab;
  const got = await readFamily(id, me.email);
  if (!got) return <NotYours what="Families" />;
  return (
    <Screen stage="Families" title={got.family.heading} heading={<EntityLink kind="family" id={id}>{got.family.heading}</EntityLink>} purpose="One family: its children and its parents.">
      <p className="mb-2">
        <Link href="/setup/families">← Families</Link>
      </p>
      <FamilyView id={id} family={got.family} next={got.next} tab={typeof tab === "string" ? tab : undefined} me={me.email} />
    </Screen>
  );
}
