import { Screen } from "@/components/app-frame";
import { BulkSteps } from "@/components/bulk-steps";
import { Crumbs } from "@/components/crumbs";
import { requireStaff } from "@/lib/auth";
import { SPECS } from "@/lib/bulk-kinds";
import { needRight } from "@/lib/rights";
import { keeper } from "../gate";
import { checkStock, saveStock } from "./actions";

// Stock, Upload a count (SO-bulk-upload, ADR 0220): a termly count from a spreadsheet, one row per item, each row a count as the Count page makes
// one. For a person who keeps a store; the engine checks every row.
export default async function UploadCount() {
  await needRight("stock");
  const me = await requireStaff();
  const spec = SPECS.stock;
  const k = await keeper(me, spec.title, spec.purpose, undefined);
  if ("refused" in k) return k.refused;
  return (
    <Screen stage={spec.stage} title={spec.title} purpose={spec.purpose} trail={<Crumbs parts={[{ label: "Stock", href: "/stock" }, spec.back]} here={spec.title} />}>
      <BulkSteps spec={spec} here="/stock/upload" check={checkStock} save={saveStock} />
    </Screen>
  );
}
