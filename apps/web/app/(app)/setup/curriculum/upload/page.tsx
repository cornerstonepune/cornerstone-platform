import { Screen } from "@/components/app-frame";
import { NotYours } from "@/components/not-yours";
import { requireStaff } from "@/lib/auth";
import { SPECS } from "@/lib/bulk-kinds";
import { requireRight } from "@/lib/rights";
import { checkObjectives, saveObjectives } from "./actions";
import { mayUpload, notForYou, trail, UploadBody } from "./upload-screen";

// Curriculum, Upload, Objectives (SO-bulk-upload, ADR 0220): new objectives, and the empty fields of existing ones, from a spreadsheet.
export default async function UploadObjectives() {
  await requireStaff();
  if (!(await requireRight("curriculum"))) return <NotYours what="Curriculum" right />;
  const may = await mayUpload("objectives");
  if (may === false) return notForYou("objectives");
  const spec = SPECS.objectives;
  return (
    <Screen stage={spec.stage} title={spec.title} purpose={spec.purpose} trail={trail("objectives")}>
      <UploadBody kind="objectives" may={may} here="/setup/curriculum/upload" check={checkObjectives} save={saveObjectives} />
    </Screen>
  );
}
