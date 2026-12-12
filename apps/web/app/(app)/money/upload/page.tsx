import { Screen } from "@/components/app-frame";
import { BulkSteps } from "@/components/bulk-steps";
import { Crumbs } from "@/components/crumbs";
import { requireStaff } from "@/lib/auth";
import { SPECS } from "@/lib/bulk-kinds";
import { needRight } from "@/lib/rights";
import { checkClaims, saveClaims } from "./actions";

// Money, Upload claims (SO-bulk-upload, ADR 0220): many claims from a spreadsheet, one row per thing paid for, each filed as the claim form files
// it, into the same approval queue. The category is suggested from the note and the person keeps or changes it; the approver may still change it.
export default async function UploadClaims() {
  await needRight("money");
  await requireStaff();
  const spec = SPECS.expenses;
  return (
    <Screen stage={spec.stage} title={spec.title} purpose={spec.purpose} trail={<Crumbs parts={[spec.back]} here={spec.title} />}>
      <p className="m-0 text-[length:var(--text-secondary)] text-[var(--ink-muted)]">Each claim is filed without its bill: open the claim afterwards to add the bill.</p>
      <BulkSteps spec={spec} here="/money/upload" check={checkClaims} save={saveClaims} />
    </Screen>
  );
}
