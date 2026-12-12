import { Screen } from "@/components/app-frame";
import { NotYours } from "@/components/not-yours";
import { requireStaff } from "@/lib/auth";
import { SPECS } from "@/lib/bulk-kinds";
import { requireRight } from "@/lib/rights";
import { checkActivities, saveActivities } from "../actions";
import { mayUpload, notForYou, trail, UploadBody } from "../upload-screen";

// Curriculum, Upload, Activities (SO-bulk-upload, ADR 0220): new activities tied to their objectives, and the empty fields of existing ones.
export default async function UploadActivities() {
  await requireStaff();
  if (!(await requireRight("curriculum"))) return <NotYours what="Curriculum" right />;
  const may = await mayUpload("activities");
  if (may === false) return notForYou("activities");
  const spec = SPECS.activities;
  return (
    <Screen stage={spec.stage} title={spec.title} purpose={spec.purpose} trail={trail("activities")}>
      <UploadBody kind="activities" may={may} here="/setup/curriculum/upload/activities" check={checkActivities} save={saveActivities} />
    </Screen>
  );
}
