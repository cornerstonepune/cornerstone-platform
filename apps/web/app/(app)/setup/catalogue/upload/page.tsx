import { Screen } from "@/components/app-frame";
import { BulkSteps } from "@/components/bulk-steps";
import { Crumbs } from "@/components/crumbs";
import { EmptyState } from "@/components/empty-state";
import { NotForYou } from "@/components/not-for-you";
import { requireStaff } from "@/lib/auth";
import { SPECS } from "@/lib/bulk-kinds";
import { searchItems } from "@/lib/catalogue-data";
import { needRight } from "@/lib/rights";
import { checkCatalogue, saveCatalogue } from "./actions";

// Setup, Catalogue, Upload items (SO-bulk-upload, ADR 0220): new items and the empty fields of existing ones (where kept, price for one unit) from a
// spreadsheet. For a coordinator or above, as setting a category is; the engine checks every row and refuses anyone else again.
export default async function UploadCatalogue() {
  await needRight("setup");
  const me = await requireStaff();
  const spec = SPECS.catalogue;
  const got = await searchItems(me.email, "");
  if (got.ok && !got.value.can.categorise)
    return <NotForYou stage={spec.stage} title={spec.title} who="coordinators and the founders" back={{ href: "/setup/catalogue", label: "Back to Catalogue" }} />;
  return (
    <Screen stage={spec.stage} title={spec.title} purpose={spec.purpose} trail={<Crumbs parts={[spec.back]} here={spec.title} />}>
      {got.ok ? <BulkSteps spec={spec} here="/setup/catalogue/upload" check={checkCatalogue} save={saveCatalogue} /> : <EmptyState>{got.words}</EmptyState>}
    </Screen>
  );
}
